// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint16, euint32, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Blendlings: paint-yourself hide-and-seek in an encrypted 3D house
/// @notice Hiders pick a surface patch and a cell on it, then paint each body part (head, torso, arms, legs:
///         hue, shade and pattern) and strike a pose. Everything is an encrypted input. Legs are judged against
///         the surface, the upper body against the backdrop behind the spot; the worst-painted part sets a catch
///         radius, all under encryption. Seekers fire up to five encrypted paint shots. Only which hiders were
///         caught becomes public, through a KMS decryption proof.
/// @dev    Not audited. Testnet game with non-transferable points ("seeds").
contract Blendlings is ZamaEthereumConfig {
    // ------------------------------------------------------------------
    // Rules
    // ------------------------------------------------------------------

    uint8 public constant PATCHES = 128; // hiding spots in The House, numbered area by area
    uint8 public constant CELLS = 16; // 4 x 4 cells per patch
    uint8 public constant MAX_SLOTS = 6;
    uint8 public constant SHOTS = 5;
    uint8 public constant NO_SHOT = 255;

    uint64 public constant START_SEEDS = 300;
    uint64 public constant REFILL_SEEDS = 150;
    uint64 public constant REFILL_COOLDOWN = 6 hours;
    uint64 public constant HIDE_STAKE = 40;
    uint64 public constant SEEK_COST = 25;
    uint64 public constant SEEK_TIMEOUT = 15 minutes;
    uint64 public constant SCAN_COST = 10;
    /// @notice A hider has to stay hidden this long before slipping away counts as an escape.
    uint64 public constant MIN_HIDE = 2 minutes;
    uint8 public constant ZONES = 14;
    uint8 public constant SCAN_ZONES = 2;
    uint8 public constant PARTS = 4; // head, torso, arms, legs
    /// @notice hide() inputs: patch, cell, paint of each part, patterns (2 bits per part), pose (cosmetic).
    uint8 public constant LOOK_INPUTS = 8;

    /// @notice Every spot, 4 bytes per patch: surface colour, backdrop colour, surface pattern, backdrop pattern.
    ///         Colours are hue (0..31) * 8 + shade (0..7). Generated from web/src/game/home.ts
    ///         (web/scripts/sync-contract.py).
    bytes public constant SPOTS =
        hex"cb1902013d68000122220000a2aa0000aaaa0000242400000c15000019190101a9a900005252020260600202686801014c4c01016a6a0101277c00027c7c020296960000d3d301012e2e000018180000424201010d7c02000b0b01017c7c000002020101021a0100242400009898020248480101501c00015a5a02021a1a00001a1a0000d8c80201c8c801018a8a0000080801011dbb0000bcbc000058530000f8f80101bbbb0000888800007c7c0202fcfc01019e9e000098980000ecec0101667c00028c8c02028b8b0101f0f002021c1c0101ebeb0101bdbd0202eaea0101d0d001013e3e02020b0b00002826000226260202323201012d2d00002d2d00005b5b0000aaaa000050500101202001012a2a00002121010118180202484801016a6a02026a6a02022c2c0101767600001c1c01011c7a0100989800001f1f0101dfdf02021a1a00005050020250500000b0b000002a2a01012e2e0202f4f40101202000006a6a0202f3f302027a7a02027a7a0202181801011a180000181800000a0a0202505002023b3b0000181802022828010125250000256a000250500202325002021c1c02026a6a02028e8e00009f3a00003a3a0000000000009a9a0101aeae000022220101cece010134ce02012c2c01012d2d0000c8d00000d0d000003a3a000010100101101001011010010118180101181001012a1000012a180001";

    // Catch region = rows within r of the hider's row AND columns within r of its column.
    // Index = centre * 4 + r, bit = cell (row * 4 + column).
    uint16[16] private ROW_BAND = [
        15, 255, 4095, 65535, 240, 4095, 65535, 65535, 3840, 65520, 65535, 65535, 61440, 65280, 65520, 65535
    ];
    uint16[16] private COL_BAND = [
        4369, 13107, 30583, 65535, 8738, 30583, 65535, 65535, 17476, 61166, 65535, 65535, 34952, 52428, 61166, 65535
    ];

    // The areas of the house, for the seeker's scan. Spots are numbered area by area, so an area is a range of ids:
    // first | (one past the last) << 8. Unused entries are empty ranges, so a bad area number counts nobody.
    // No spot on this level is covered by furniture, so every cell of every spot can be hit (checked by the web tests).
    uint16[16] private ZONE_RANGE = [3328, 6157, 8472, 10785, 12842, 14898, 16954, 19010, 21322, 23379, 25435, 27491, 30827, 32888, 0, 0];

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    struct Slot {
        address owner;
        uint64 bounty;
        uint64 hiddenAt;
        uint32 nonce;
        euint8 patch; // 0..127
        euint8 cell; // 0..15
        euint8[4] paints; // head, torso, arms, legs: hue * 8 + shade
        euint8 patterns; // 2 bits per part: 0 plain, 1 stripes, 2 dots
        euint8 pose; // cosmetic, revealed with the rest when caught
        euint8 radius; // 1..3, how far off a shot may land and still catch
        euint16 region; // cells of the patch where a shot catches this hider
    }

    struct Seek {
        address seeker;
        bool resolved;
        uint64 createdAt;
        uint8 caughtMask; // cleartext after resolve
        uint256 nonces; // 6 x uint32 slot nonces at seek time
        euint8 encMask; // encrypted bitmask of caught slots, publicly decryptable
        euint8 rustles; // encrypted bitmask of shots that landed on a hider's patch, seeker only
    }

    struct Player {
        uint64 seeds;
        uint64 lastRefill;
        bool joined;
        uint8 slotPlusOne;
        uint32 catches;
        uint32 escapes;
        uint64 bestEscape;
    }

    Slot[MAX_SLOTS] private _slots;
    mapping(address => Player) private _players;
    Seek[] private _seeks;

    struct Scan {
        address seeker;
        euint8[2] counts; // encrypted, readable by the seeker only
    }
    Scan[] private _scans;
    uint256 public pendingSeeks;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event Joined(address indexed player, uint64 seeds);
    event Refilled(address indexed player, uint64 seeds);
    event Hid(address indexed player, uint8 indexed slot, uint32 nonce);
    event Sought(uint256 indexed seekId, address indexed seeker, uint8 targets);
    event Scanned(uint256 indexed scanId, address indexed seeker, uint8 targets);
    event SeekResolved(uint256 indexed seekId, uint8 caughtMask);
    /// @param look handles in hide() input order (patch, cell, 4 paints, patterns, pose), now publicly decryptable.
    event Caught(
        uint256 indexed seekId,
        address indexed seeker,
        address indexed hider,
        uint8 slot,
        uint64 bounty,
        bytes32[8] look
    );
    event SeekCancelled(uint256 indexed seekId);
    event SlippedAway(address indexed player, uint8 indexed slot, uint64 bounty);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------

    error AlreadyJoined();
    error NotJoined();
    error NotEnoughSeeds();
    error RefillNotReady();
    error AlreadyHiding();
    error RoomFull();
    error NotHiding();
    error NothingToSeek();
    error SeeksPending();
    error UnknownSeek();
    error AlreadyResolved();
    error SeekNotStale();
    error BadShots();
    error BadLook();
    error TooSoon();

    // ------------------------------------------------------------------
    // Seeds
    // ------------------------------------------------------------------

    function join() external {
        Player storage p = _players[msg.sender];
        if (p.joined) revert AlreadyJoined();
        p.joined = true;
        p.seeds = START_SEEDS;
        p.lastRefill = uint64(block.timestamp);
        emit Joined(msg.sender, START_SEEDS);
    }

    function refill() external {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.seeds >= SEEK_COST || block.timestamp < p.lastRefill + REFILL_COOLDOWN) revert RefillNotReady();
        p.seeds += REFILL_SEEDS;
        p.lastRefill = uint64(block.timestamp);
        emit Refilled(msg.sender, REFILL_SEEDS);
    }

    // ------------------------------------------------------------------
    // Hiding
    // ------------------------------------------------------------------

    /// @notice Hide on an encrypted spot with an encrypted paint job.
    /// @param look patch, cell, paint of head, torso, arms and legs, patterns (2 bits per part, head in the low
    ///        bits), pose. Out-of-range spots are wrapped and bad patterns never match, revealing nothing.
    function hide(externalEuint8[] calldata look, bytes calldata inputProof) external {
        if (look.length != LOOK_INPUTS) revert BadLook();
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.slotPlusOne != 0) revert AlreadyHiding();
        if (p.seeds < HIDE_STAKE) revert NotEnoughSeeds();
        uint8 s = _freeSlot();
        Slot storage slot = _slots[s];

        slot.patch = FHE.and(FHE.fromExternal(look[0], inputProof), uint8(PATCHES - 1));
        slot.cell = FHE.and(FHE.fromExternal(look[1], inputProof), uint8(15));
        for (uint8 k = 0; k < PARTS; k++) slot.paints[k] = FHE.fromExternal(look[2 + k], inputProof);
        slot.patterns = FHE.fromExternal(look[6], inputProof);
        slot.pose = FHE.fromExternal(look[7], inputProof);
        slot.radius = _radius(slot.patch, slot.paints, slot.patterns);
        slot.region = _region(slot.cell, slot.radius);

        bytes32[8] memory hs = _lookHandles(slot);
        for (uint8 k = 0; k < LOOK_INPUTS; k++) {
            FHE.allowThis(euint8.wrap(hs[k]));
            FHE.allow(euint8.wrap(hs[k]), msg.sender);
        }
        FHE.allowThis(slot.radius);
        FHE.allow(slot.radius, msg.sender);
        FHE.allowThis(slot.region);

        p.seeds -= HIDE_STAKE;
        p.slotPlusOne = s + 1;
        slot.owner = msg.sender;
        slot.bounty = HIDE_STAKE;
        slot.hiddenAt = uint64(block.timestamp);
        slot.nonce += 1;

        emit Hid(msg.sender, s, slot.nonce);
    }

    function slipAway() external {
        Player storage p = _players[msg.sender];
        if (p.slotPlusOne == 0) revert NotHiding();
        if (pendingSeeks != 0) revert SeeksPending();
        uint8 s = p.slotPlusOne - 1;
        Slot storage slot = _slots[s];
        if (block.timestamp < slot.hiddenAt + MIN_HIDE) revert TooSoon();
        uint64 bounty = slot.bounty;
        p.seeds += bounty;
        p.escapes += 1;
        if (bounty > p.bestEscape) p.bestEscape = bounty;
        p.slotPlusOne = 0;
        slot.owner = address(0);
        slot.bounty = 0;
        emit SlippedAway(msg.sender, s, bounty);
    }

    // ------------------------------------------------------------------
    // Seeking
    // ------------------------------------------------------------------

    /// @notice Fire up to five encrypted paint shots. shots[2k] = patch, shots[2k+1] = cell.
    ///         Unused shots use patch 255 and never match.
    function seek(externalEuint8[] calldata shots, bytes calldata inputProof) external returns (uint256 id) {
        if (shots.length != 2 * SHOTS) revert BadShots();
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.seeds < SEEK_COST) revert NotEnoughSeeds();

        euint8[SHOTS] memory sp;
        euint8[SHOTS] memory sc;
        for (uint8 k = 0; k < SHOTS; k++) {
            sp[k] = FHE.fromExternal(shots[2 * k], inputProof);
            sc[k] = FHE.and(FHE.fromExternal(shots[2 * k + 1], inputProof), uint8(15));
        }

        euint8 caught = FHE.asEuint8(0);
        ebool[SHOTS] memory rustle;
        for (uint8 k = 0; k < SHOTS; k++) rustle[k] = FHE.asEbool(false);

        uint256 nonces;
        uint8 targets;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            targets++;
            nonces |= uint256(slot.nonce) << (32 * i);
            ebool hit = FHE.asEbool(false);
            for (uint8 k = 0; k < SHOTS; k++) {
                ebool samePatch = FHE.eq(slot.patch, sp[k]);
                ebool inRegion = FHE.ne(FHE.and(FHE.shr(slot.region, sc[k]), uint16(1)), uint16(0));
                hit = FHE.or(hit, FHE.and(samePatch, inRegion));
                rustle[k] = FHE.or(rustle[k], samePatch);
            }
            caught = FHE.or(caught, FHE.select(hit, FHE.asEuint8(uint8(1) << i), FHE.asEuint8(0)));
        }
        if (targets == 0) revert NothingToSeek();

        euint8 rustles = FHE.asEuint8(0);
        for (uint8 k = 0; k < SHOTS; k++) {
            rustles = FHE.or(rustles, FHE.select(rustle[k], FHE.asEuint8(uint8(1) << k), FHE.asEuint8(0)));
        }

        // The fee feeds everyone still hiding.
        _payHiders(p, SEEK_COST, targets);

        FHE.allowThis(caught);
        FHE.makePubliclyDecryptable(caught);
        FHE.allowThis(rustles);
        FHE.allow(rustles, msg.sender);

        id = _seeks.length;
        _seeks.push(
            Seek({
                seeker: msg.sender,
                resolved: false,
                createdAt: uint64(block.timestamp),
                caughtMask: 0,
                nonces: nonces,
                encMask: caught,
                rustles: rustles
            })
        );
        pendingSeeks += 1;
        emit Sought(id, msg.sender, targets);
    }

    /// @notice Scan two encrypted zones. Returns, privately to the seeker, how many Blendlings hide in each.
    ///         Nobody learns which zones were scanned. Invalid zone numbers count zero.
    function scan(externalEuint8 zoneA, externalEuint8 zoneB, bytes calldata inputProof) external returns (uint256 id) {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.seeds < SCAN_COST) revert NotEnoughSeeds();

        euint8[2] memory from;
        euint8[2] memory to;
        (from[0], to[0]) = _zoneRange(FHE.fromExternal(zoneA, inputProof));
        (from[1], to[1]) = _zoneRange(FHE.fromExternal(zoneB, inputProof));
        euint8[2] memory counts = [FHE.asEuint8(0), FHE.asEuint8(0)];
        uint8 targets;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            targets++;
            for (uint8 k = 0; k < SCAN_ZONES; k++) {
                ebool inZone = FHE.and(FHE.ge(slot.patch, from[k]), FHE.lt(slot.patch, to[k]));
                counts[k] = FHE.add(counts[k], FHE.select(inZone, FHE.asEuint8(1), FHE.asEuint8(0)));
            }
        }
        if (targets == 0) revert NothingToSeek();
        _payHiders(p, SCAN_COST, targets);

        id = _scans.length;
        Scan storage sc = _scans.push();
        sc.seeker = msg.sender;
        for (uint8 k = 0; k < SCAN_ZONES; k++) {
            FHE.allowThis(counts[k]);
            FHE.allow(counts[k], msg.sender);
            sc.counts[k] = counts[k];
        }
        emit Scanned(id, msg.sender, targets);
    }

    /// @notice Settle a seek with the KMS public decryption of its caught-mask. Anyone can call it.
    function resolveSeek(uint256 id, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external {
        if (id >= _seeks.length) revert UnknownSeek();
        Seek storage sk = _seeks[id];
        if (sk.resolved) revert AlreadyResolved();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(sk.encMask);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
        uint8 mask = abi.decode(abiEncodedCleartexts, (uint8));

        sk.resolved = true;
        sk.caughtMask = mask;
        pendingSeeks -= 1;

        Player storage seeker = _players[sk.seeker];
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (mask & (uint8(1) << i) == 0) continue;
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || uint32(sk.nonces >> (32 * i)) != slot.nonce) continue;
            address hider = slot.owner;
            uint64 bounty = slot.bounty;
            seeker.seeds += bounty;
            seeker.catches += 1;
            _players[hider].slotPlusOne = 0;
            // The reveal: where it was, how it was painted and how it posed.
            bytes32[8] memory look = _lookHandles(slot);
            for (uint8 k = 0; k < LOOK_INPUTS; k++) FHE.makePubliclyDecryptable(euint8.wrap(look[k]));
            slot.owner = address(0);
            slot.bounty = 0;
            emit Caught(id, sk.seeker, hider, i, bounty, look);
        }
        emit SeekResolved(id, mask);
    }

    function cancelStaleSeek(uint256 id) external {
        if (id >= _seeks.length) revert UnknownSeek();
        Seek storage sk = _seeks[id];
        if (sk.resolved) revert AlreadyResolved();
        if (block.timestamp < sk.createdAt + SEEK_TIMEOUT) revert SeekNotStale();
        sk.resolved = true;
        pendingSeeks -= 1;
        emit SeekCancelled(id);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function getPlayer(
        address who
    )
        external
        view
        returns (bool joined, uint64 seeds, uint64 lastRefill, int8 slot, uint32 catches, uint32 escapes, uint64 bestEscape)
    {
        Player storage p = _players[who];
        return (
            p.joined,
            p.seeds,
            p.lastRefill,
            int8(int256(uint256(p.slotPlusOne))) - 1,
            p.catches,
            p.escapes,
            p.bestEscape
        );
    }

    /// @notice look = handles in hide() input order (patch, cell, 4 paints, patterns, pose).
    function getSlot(
        uint8 i
    )
        external
        view
        returns (address owner, uint64 bounty, uint64 hiddenAt, uint32 nonce, bytes32[8] memory look, euint8 radius)
    {
        Slot storage s = _slots[i];
        return (s.owner, s.bounty, s.hiddenAt, s.nonce, _lookHandles(s), s.radius);
    }

    function getSlots()
        external
        view
        returns (address[MAX_SLOTS] memory owners, uint64[MAX_SLOTS] memory bounties, uint64[MAX_SLOTS] memory hiddenAt)
    {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            owners[i] = _slots[i].owner;
            bounties[i] = _slots[i].bounty;
            hiddenAt[i] = _slots[i].hiddenAt;
        }
    }

    function scanCount() external view returns (uint256) {
        return _scans.length;
    }

    function getScan(uint256 id) external view returns (address seeker, euint8 countA, euint8 countB) {
        Scan storage sc = _scans[id];
        return (sc.seeker, sc.counts[0], sc.counts[1]);
    }

    function seekCount() external view returns (uint256) {
        return _seeks.length;
    }

    function getSeek(
        uint256 id
    )
        external
        view
        returns (address seeker, bool resolved, uint64 createdAt, uint8 caughtMask, euint8 encMask, euint8 rustles)
    {
        Seek storage sk = _seeks[id];
        return (sk.seeker, sk.resolved, sk.createdAt, sk.caughtMask, sk.encMask, sk.rustles);
    }

    // ------------------------------------------------------------------
    // Internal
    // ------------------------------------------------------------------

    /// @dev Splits a seeker's fee across every other hider (dust to the first).
    function _payHiders(Player storage p, uint64 cost, uint8 targets) private {
        p.seeds -= cost;
        uint64 share = cost / targets;
        uint64 dust = cost - share * targets;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            slot.bounty += share + dust;
            dust = 0;
        }
    }

    /// @dev The range of spot ids of an encrypted area number; out of range areas get an empty range.
    function _zoneRange(euint8 zone) private returns (euint8 from, euint8 to) {
        euint16 r = FHE.select(FHE.lt(zone, ZONES), _lookup16(ZONE_RANGE, FHE.and(zone, uint8(15))), FHE.asEuint16(0));
        from = FHE.asEuint8(r);
        to = FHE.asEuint8(FHE.shr(r, uint8(8)));
    }

    function _freeSlot() private view returns (uint8) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (_slots[i].owner == address(0)) return i;
        }
        revert RoomFull();
    }

    function _lookHandles(Slot storage s) private view returns (bytes32[8] memory h) {
        h[0] = euint8.unwrap(s.patch);
        h[1] = euint8.unwrap(s.cell);
        for (uint8 k = 0; k < PARTS; k++) h[2 + k] = euint8.unwrap(s.paints[k]);
        h[6] = euint8.unwrap(s.patterns);
        h[7] = euint8.unwrap(s.pose);
    }

    /// A colour (or pattern) a part is judged against, pre-split into hue and shade.
    struct Target {
        euint8 hue;
        euint8 shade;
        euint8 pattern;
    }

    /// @dev Paint and colours are hue (0..31) * 8 + shade (0..7).
    ///      part error = min(circular hue distance + shade distance, 8) + 2 for a wrong pattern;
    ///      legs are judged against the surface, head, torso and arms against the backdrop;
    ///      radius = 1 + min(worst part error / 2, 2), all encrypted.
    function _radius(euint8 patch, euint8[4] storage paints, euint8 patterns) private returns (euint8) {
        euint32 spot = _lookupSpot(patch);
        Target memory surface = _target(FHE.asEuint8(spot), FHE.asEuint8(FHE.shr(spot, uint8(16))));
        Target memory backdrop = _target(FHE.asEuint8(FHE.shr(spot, uint8(8))), FHE.asEuint8(FHE.shr(spot, uint8(24))));
        euint8 worst = _partError(paints[3], FHE.shr(patterns, uint8(6)), surface);
        for (uint8 k = 0; k < 3; k++) {
            euint8 pat = FHE.and(k == 0 ? patterns : FHE.shr(patterns, uint8(2 * k)), uint8(3));
            worst = FHE.max(worst, _partError(paints[k], pat, backdrop));
        }
        return FHE.add(FHE.min(FHE.shr(worst, uint8(1)), uint8(2)), uint8(1));
    }

    function _target(euint8 color, euint8 pattern) private returns (Target memory t) {
        t.hue = FHE.shr(color, uint8(3));
        t.shade = FHE.and(color, uint8(7));
        t.pattern = FHE.and(pattern, uint8(3));
    }

    function _partError(euint8 paint, euint8 pattern, Target memory t) private returns (euint8) {
        euint8 dh = _absDiff(FHE.shr(paint, uint8(3)), t.hue);
        dh = FHE.select(FHE.gt(dh, uint8(16)), FHE.sub(uint8(32), dh), dh);
        euint8 err = FHE.min(FHE.add(dh, _absDiff(FHE.and(paint, uint8(7)), t.shade)), uint8(8));
        return FHE.add(err, FHE.shl(FHE.asEuint8(FHE.ne(pattern, t.pattern)), uint8(1)));
    }

    function _absDiff(euint8 a, euint8 b) private returns (euint8) {
        return FHE.select(FHE.ge(a, b), FHE.sub(a, b), FHE.sub(b, a));
    }

    /// @dev Encrypted-index lookup into SPOTS: a binary tree of selects over the 7 index bits (127 selects, the
    ///      bulk of hide()'s cost). One 32-bit tree fetches the surface and the backdrop together.
    function _lookupSpot(euint8 patch) private returns (euint32) {
        bytes memory spots = SPOTS;
        euint32[] memory level = new euint32[](PATCHES);
        for (uint8 i = 0; i < PATCHES; i++) {
            uint256 o = 4 * uint256(i);
            uint32 v = uint32(uint8(spots[o])) |
                (uint32(uint8(spots[o + 1])) << 8) |
                (uint32(uint8(spots[o + 2])) << 16) |
                (uint32(uint8(spots[o + 3])) << 24);
            level[i] = FHE.asEuint32(v);
        }
        uint256 n = PATCHES;
        for (uint8 b = 0; n > 1; b++) {
            ebool bit = FHE.ne(FHE.and(patch, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }

    function _region(euint8 cell, euint8 radius) private returns (euint16) {
        return
            FHE.and(
                _lookup16(ROW_BAND, FHE.or(FHE.and(cell, uint8(12)), radius)),
                _lookup16(COL_BAND, FHE.or(FHE.shl(FHE.and(cell, uint8(3)), uint8(2)), radius))
            );
    }

    /// @dev Encrypted-index lookup into a 16-entry table (index 0..15).
    function _lookup16(uint16[16] storage table, euint8 idx) private returns (euint16) {
        euint16[] memory level = new euint16[](16);
        for (uint8 i = 0; i < 16; i++) level[i] = FHE.asEuint16(table[i]);
        uint256 n = 16;
        for (uint8 b = 0; b < 4; b++) {
            ebool bit = FHE.ne(FHE.and(idx, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }
}
