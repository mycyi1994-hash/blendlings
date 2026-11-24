// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint16, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Blendlings: paint-yourself hide-and-seek in an encrypted 3D room
/// @notice Hiders pick a surface patch and a cell on it, then paint their body (hue, shade, pattern).
///         Everything is an encrypted input. The contract computes how well the paint matches the surface
///         and turns it into a catch radius, all under encryption. Seekers fire up to five encrypted paint
///         shots. Only which hiders were caught becomes public, through a KMS decryption proof.
/// @dev    Not audited. Testnet game with non-transferable points ("seeds").
contract Blendlings is ZamaEthereumConfig {
    // ------------------------------------------------------------------
    // Rules
    // ------------------------------------------------------------------

    uint8 public constant PATCHES = 64; // hideable surfaces in the room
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
    uint8 public constant ZONES = 6;
    uint8 public constant SCAN_ZONES = 2;

    /// @notice Colour of every patch: hue (0..31) * 8 + shade (0..7). Generated from web/src/game/room.ts.
    bytes public constant PATCH_COLORS =
        hex"2022202222d4d42020d4d4222220222090909090484848481d1d1d1d3b3b28b2b2b8b8b8b81b184a4a2424ee7e2c382c382f08fc7a837878ba28fb5858a018f3";
    uint64 public constant PATTERN_PLAIN = 12030821320557068288;
    uint64 public constant PATTERN_STRIPES = 72591957762767263;
    uint64 public constant PATTERN_DOTS = 6343330795389716064;

    // Catch region = rows within r of the hider's row AND columns within r of its column.
    // Index = centre * 4 + r, bit = cell (row * 4 + column).
    uint16[16] private ROW_BAND = [
        15, 255, 4095, 65535, 240, 4095, 65535, 65535, 3840, 65520, 65535, 65535, 61440, 65280, 65520, 65535
    ];
    uint16[16] private COL_BAND = [
        4369, 13107, 30583, 65535, 8738, 30583, 65535, 65535, 17476, 61166, 65535, 65535, 34952, 52428, 61166, 65535
    ];

    // Cells covered by furniture, per patch (bit = cell). Hiding there is caught by any shot on the patch,
    // so nobody can become unreachable.
    // Six areas of the room (bit = patch). A scan privately counts the Blendlings hiding in an area.
    uint64[6] private ZONE_MASK = [135392157696, 8649163084499291136, 8658662457544, 9292614881131888646, 216172783994077233, 288784530029679360];

    uint16[64] private BLOCKED = [
        4352, 96, 1904, 1632, 4369, 0, 52428, 0, 1, 0, 0, 16656, 771, 3264, 4080, 1024, 65280, 13311, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 61440, 61440, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    ];

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    struct Slot {
        address owner;
        uint64 bounty;
        uint64 hiddenAt;
        uint32 nonce;
        euint8 patch; // 0..63
        euint8 cell; // 0..15
        euint8 paint; // hue * 4 + shade
        euint8 pattern; // 0 plain, 1 stripes, 2 dots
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
    event Caught(
        uint256 indexed seekId,
        address indexed seeker,
        address indexed hider,
        uint8 slot,
        uint64 bounty,
        euint8 patch,
        euint8 cell,
        euint8 paint,
        euint8 pattern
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
    /// @dev Out-of-range inputs are clamped without revealing anything.
    function hide(
        externalEuint8 encPatch,
        externalEuint8 encCell,
        externalEuint8 encPaint,
        externalEuint8 encPattern,
        bytes calldata inputProof
    ) external {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.slotPlusOne != 0) revert AlreadyHiding();
        if (p.seeds < HIDE_STAKE) revert NotEnoughSeeds();
        uint8 s = _freeSlot();

        euint8 patch = FHE.and(FHE.fromExternal(encPatch, inputProof), uint8(63));
        euint8 cell = FHE.and(FHE.fromExternal(encCell, inputProof), uint8(15));
        euint8 paint = FHE.fromExternal(encPaint, inputProof);
        euint8 pattern = FHE.fromExternal(encPattern, inputProof);
        pattern = FHE.select(FHE.lt(pattern, uint8(3)), pattern, FHE.asEuint8(0));

        euint8 radius = _radius(patch, paint, pattern);
        euint16 region = _region(patch, cell, radius);

        FHE.allowThis(patch);
        FHE.allowThis(cell);
        FHE.allowThis(paint);
        FHE.allowThis(pattern);
        FHE.allowThis(radius);
        FHE.allowThis(region);
        FHE.allow(patch, msg.sender);
        FHE.allow(cell, msg.sender);
        FHE.allow(paint, msg.sender);
        FHE.allow(pattern, msg.sender);
        FHE.allow(radius, msg.sender);

        p.seeds -= HIDE_STAKE;
        p.slotPlusOne = s + 1;

        Slot storage slot = _slots[s];
        slot.owner = msg.sender;
        slot.bounty = HIDE_STAKE;
        slot.hiddenAt = uint64(block.timestamp);
        slot.nonce += 1;
        slot.patch = patch;
        slot.cell = cell;
        slot.paint = paint;
        slot.pattern = pattern;
        slot.radius = radius;
        slot.region = region;

        emit Hid(msg.sender, s, slot.nonce);
    }

    function slipAway() external {
        Player storage p = _players[msg.sender];
        if (p.slotPlusOne == 0) revert NotHiding();
        if (pendingSeeks != 0) revert SeeksPending();
        uint8 s = p.slotPlusOne - 1;
        Slot storage slot = _slots[s];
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

        euint64[2] memory masks = [
            _zoneMask(FHE.fromExternal(zoneA, inputProof)),
            _zoneMask(FHE.fromExternal(zoneB, inputProof))
        ];
        euint8[2] memory counts = [FHE.asEuint8(0), FHE.asEuint8(0)];
        uint8 targets;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            targets++;
            for (uint8 k = 0; k < SCAN_ZONES; k++) {
                ebool inZone = FHE.ne(FHE.and(FHE.shr(masks[k], slot.patch), uint64(1)), uint64(0));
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
            // The reveal: where it was and how it was painted.
            FHE.makePubliclyDecryptable(slot.patch);
            FHE.makePubliclyDecryptable(slot.cell);
            FHE.makePubliclyDecryptable(slot.paint);
            FHE.makePubliclyDecryptable(slot.pattern);
            slot.owner = address(0);
            slot.bounty = 0;
            emit Caught(id, sk.seeker, hider, i, bounty, slot.patch, slot.cell, slot.paint, slot.pattern);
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

    function getSlot(
        uint8 i
    )
        external
        view
        returns (
            address owner,
            uint64 bounty,
            uint64 hiddenAt,
            uint32 nonce,
            euint8 patch,
            euint8 cell,
            euint8 paint,
            euint8 pattern,
            euint8 radius
        )
    {
        Slot storage s = _slots[i];
        return (s.owner, s.bounty, s.hiddenAt, s.nonce, s.patch, s.cell, s.paint, s.pattern, s.radius);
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

    function _zoneMask(euint8 zone) private returns (euint64) {
        euint64 mask = FHE.asEuint64(0);
        for (uint8 z = 0; z < ZONES; z++) {
            mask = FHE.select(FHE.eq(zone, z), FHE.asEuint64(ZONE_MASK[z]), mask);
        }
        return mask;
    }

    function _freeSlot() private view returns (uint8) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (_slots[i].owner == address(0)) return i;
        }
        revert RoomFull();
    }

    /// @dev Paint and colours are hue (0..31) * 8 + shade (0..7).
    ///      error = circular hue distance + shade distance + 2 for a pattern mismatch;
    ///      radius = 1 + min(error / 2, 2), all encrypted.
    function _radius(euint8 patch, euint8 paint, euint8 pattern) private returns (euint8) {
        euint8 colorErr = FHE.min(_colorError(_lookupColor(patch), paint), uint8(8));
        euint8 err = FHE.add(colorErr, FHE.select(_patternOk(patch, pattern), FHE.asEuint8(0), FHE.asEuint8(2)));
        return FHE.add(FHE.min(FHE.shr(err, uint8(1)), uint8(2)), uint8(1));
    }

    function _colorError(euint8 color, euint8 paint) private returns (euint8) {
        return FHE.add(_hueDistance(color, paint), _absDiff(FHE.and(paint, uint8(7)), FHE.and(color, uint8(7))));
    }

    function _hueDistance(euint8 color, euint8 paint) private returns (euint8) {
        euint8 dh = _absDiff(FHE.shr(paint, uint8(3)), FHE.shr(color, uint8(3)));
        return FHE.select(FHE.gt(dh, uint8(16)), FHE.sub(uint8(32), dh), dh);
    }

    function _absDiff(euint8 a, euint8 b) private returns (euint8) {
        return FHE.select(FHE.ge(a, b), FHE.sub(a, b), FHE.sub(b, a));
    }

    function _patternOk(euint8 patch, euint8 pattern) private returns (ebool) {
        euint64 patMask = FHE.select(
            FHE.eq(pattern, uint8(0)),
            FHE.asEuint64(PATTERN_PLAIN),
            FHE.select(FHE.eq(pattern, uint8(1)), FHE.asEuint64(PATTERN_STRIPES), FHE.asEuint64(PATTERN_DOTS))
        );
        return FHE.eq(FHE.and(FHE.shr(patMask, patch), uint64(1)), uint64(1));
    }

    /// @dev Encrypted-index lookup into PATCH_COLORS: a binary tree of selects over the 6 index bits.
    function _lookupColor(euint8 patch) private returns (euint8) {
        bytes memory colors = PATCH_COLORS;
        euint8[] memory level = new euint8[](PATCHES);
        for (uint8 i = 0; i < PATCHES; i++) level[i] = FHE.asEuint8(uint8(colors[i]));
        uint256 n = PATCHES;
        for (uint8 b = 0; b < 6; b++) {
            ebool bit = FHE.ne(FHE.and(patch, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }

    function _region(euint8 patch, euint8 cell, euint8 radius) private returns (euint16) {
        euint16 region = FHE.and(
            _lookupBand(ROW_BAND, FHE.or(FHE.and(cell, uint8(12)), radius)),
            _lookupBand(COL_BAND, FHE.or(FHE.shl(FHE.and(cell, uint8(3)), uint8(2)), radius))
        );
        ebool blocked = FHE.ne(FHE.and(FHE.shr(_lookupBlocked(patch), cell), uint16(1)), uint16(0));
        return FHE.select(blocked, FHE.asEuint16(type(uint16).max), region);
    }

    function _lookupBlocked(euint8 patch) private returns (euint16) {
        euint16[] memory level = new euint16[](PATCHES);
        for (uint8 i = 0; i < PATCHES; i++) level[i] = FHE.asEuint16(BLOCKED[i]);
        uint256 n = PATCHES;
        for (uint8 b = 0; b < 6; b++) {
            ebool bit = FHE.ne(FHE.and(patch, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }

    function _lookupBand(uint16[16] storage table, euint8 idx) private returns (euint16) {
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
