// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, euint128, externalEuint8, externalEuint128} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title BlendlingsSolo: Blendlings with a house that hides
/// @notice The same game as Blendlings (same map, same rules, same calls), plus one move: houseHide(). Anyone who has
///         joined can ask the house to hide a Blendling, so one player is enough for a round. The contract draws the
///         spot with onchain FHE randomness (FHE.randEuint8) from SPOT_TABLE, then reads the spot out of the table
///         under encryption: where the house hides is never known to anyone, the caller and the deployer included.
///         The house paints itself perfectly for the floor it stands on and never slips away. Seekers find it the
///         way they find a player: look into an area (paying its bounty), spot it, throw paint balls. A catch is
///         settled with a KMS proof, like any other.
/// @dev    Not audited. Testnet game with non-transferable points ("seeds"). Blendlings.sol is the deployed,
///         verified multiplayer contract and stays untouched; this file is a copy of it with the house added.
contract BlendlingsSolo is ZamaEthereumConfig {
    // ------------------------------------------------------------------
    // Rules
    // ------------------------------------------------------------------

    uint8 public constant REGIONS = 128; // room for 128 floor regions (floors, lawns, paths, rugs, mats); The House uses 74
    uint8 public constant MAX_SLOTS = 6;
    uint8 public constant SHOTS = 5;
    uint8 public constant NO_SHOT = 255; // an unused shot lands at (255, 255), off the map

    uint64 public constant START_SEEDS = 300;
    uint64 public constant REFILL_SEEDS = 150;
    uint64 public constant REFILL_COOLDOWN = 6 hours;
    uint64 public constant HIDE_STAKE = 40;
    /// @notice Paid when you look into the room; the ticket it buys is good for one seek (up to five balls).
    uint64 public constant SEEK_COST = 15;
    /// @notice How many areas one look can open (each costs the fee): fewer transactions for a seeker.
    uint8 public constant MAX_LOOKS = 3;
    uint64 public constant SEEK_TIMEOUT = 15 minutes;
    uint64 public constant SCAN_COST = 10;
    /// @notice A hider has to stay hidden this long before slipping away counts as an escape.
    uint64 public constant MIN_HIDE = 2 minutes;
    uint8 public constant ZONES = 14;
    uint8 public constant SCAN_ZONES = 2;
    uint8 public constant PARTS = 4; // head, torso, arms, legs
    /// @notice hide() inputs: region, x, z, paint of each part, patterns (2 bits per part), pose (cosmetic).
    uint8 public constant LOOK_INPUTS = 9;
    /// @notice Catch box half-size in grid steps (0.5 m) by paint quality: 1 + min(worst part error / 2, 2). Seekers
    ///         see the hiders and aim at them, so the box is a splash zone: a ball on your own step or the next one
    ///         always finds you, and a sloppy paint job is splashed from up to three steps away.
    uint8 public constant BASE_RADIUS = 1;
    /// @notice Most bytes of free-hand paint (and other things only the eye cares about) a hide may carry.
    uint32 public constant MAX_SKIN = 12288;
    /// @notice Rustle tiles are 16 x 16 grid steps (8 m): a ball that lands in a hider's tile rustles.
    uint8 public constant TILE_SHIFT = 4;
    uint8 public constant WORST = 10; // part error of a hider outside the region they claim
    /// @notice What a look shows in place of a hider who is not in the area looked into (no region has this number).
    uint8 public constant NOT_HERE = 255;

    /// @notice Every floor region, 8 bytes each: x0, x1, z0, z1 (grid steps, inclusive), surface colour, backdrop
    ///         colour, patterns (surface | backdrop << 2), area. Colours are hue (0..31) * 8 + shade (0..7).
    ///         Generated from web/src/game/home.ts (web/scripts/sync-contract.py). Unused entries are empty rectangles.
    bytes public constant REGION_TABLE = hex"2c37353bcb1906002c373b41cb1906004a52343c3d68040029592f4714140500747c3d450d7c02016f7343460b0b0501597d2f472e2e00014653292c020205025b67292c021a01022a392b2f141a0102397d262f141a0102333d1319bcbc000329470c26dede0a03484c0f11667c080447590c268efc0404666c141ebdbd0a056c71141ebdbd0a05597d0c26161605050f2138442d2d00060f2144502d2d00060c240f35280b00060c290c0f43430a0624290f3543430a060c29354743430a060c29474d43430a060c294d5f43430a0687991224222105077d9b0c1143430a077d9b111243430a077d87122443430a07999b122443430a077d9b243543430a077d9b354743430a077d9b474d43430a077d9b4d5f43430a07293548562c2c0508354148562c2c0508414d48562c2c05084d5948562c080108297d474d43430a08297d4d5f43430a08121e6e7a505000092935626e50500009323e727e505000091018626b202000090f18626b141405090c415f6243430a090c0f626b43430a091841626b43430a090c416b7143430a090c41717743430a090c41778943430a090c41898f43430a095155606c3b3b000a416b5f6243430a0a416b626b430a0a0a416b6b7143430a0a416b717743430a0a416b77894318020a416b898f43430a0a85917b8532500a0b6f7b818a1c1c0a0b839577892850080b6b9b5f6243430a0b6b9b626b43430a0b6b9b6b714328060b6b9b717743430a0b6b83778943430a0b959b778943430a0b6b9b898f436a0a0b2d36aeb234ce060c294aa8cb2828000c4b55aeb22a18040d4a59a8cb2810040dff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ffff00ff00000000ff";

    /// @notice Who owns a slot the house hides in (no key exists for this address).
    address public constant HOUSE = address(0x484F555345);
    /// @notice The house hides at most this many Blendlings at once, so players still find room to hide.
    uint8 public constant MAX_HOUSE = 3;
    /// @notice Spots the house can stand on: 128 x 8 bytes: x, z (grid steps), region, upper-body paint, leg paint,
    ///         patterns (2 bits per part, head in the low bits: the region's own), area, 0. Every one is a floor step
    ///         someone can walk to, with room around it, spread over every area; the paint is perfect for the region.
    ///         Generated from web/src/game/spots.ts (web/scripts/gen-spots.ts).
    uint8 public constant SPOTS = 128;
    bytes public constant SPOT_TABLE = hex"433b0314145500002a3003141455000058450314145500002f45031414550000553003141455000038320314145500004b450314145500003c450314145500006b3d062e2e0001007b33062e2e0001005a35062e2e0001007b45047c0d8001005c45062e2e0001006a2f062e2e0001007046050b0b550100582b0a1a144002002b2e091a144002007c290a1a1440020041260a1a144002006a2e0a1a144002004b2e0a1a14400200381a0cdedeaa03002a0c0cdedeaa0300460c0cdedeaa03002a250cdedeaa030046250cdedeaa03002c180cdedeaa030044180cdedeaa030050190efc8e15040048250efc8e15040058250efc8e150400550c0efc8e150400480f0efc8e150400481c0efc8e1504006a190fbdbdaa05007b251116165505007b0e1116165505005a251116165505005e0c1116165505005a181116165505006e251116165505001a39122d2d0006000c0c154343aa06000c5e194343aa0600271c164343aa06002854194343aa06000e24140b280006000c49184343aa06001e0c154343aa0600272e164343aa06002743174343aa06001853194343aa06001618140b280006000c36174343aa06008a36204343aa07009a0c1b4343aa07007d5e224343aa07007e191d4343aa07009750224343aa07009a261f4343aa07007d48214343aa07009a3e204343aa07007d2a1f4343aa0700890c1b4343aa07008e5e224343aa07008e1b1a21225507008c45204343aa0700515326082c4008007c5e284343aa08002948232c2c550800385e284343aa08006d48274343aa0800655e284343aa08003f48242c2c5508002958284343aa08005d48274343aa08007c4e284343aa0800475e284343aa08002774324343aa09000c8e344343aa0900408e344343aa09000c5f2e4343aa0900405f2e4343aa09000f76324343aa09003e76324343aa0900228a344343aa0900225f2e4343aa090031662a50500009003180334343aa090017692c20200009001583334343aa09005d773a1843800a00415f364343aa0a00418e3b4343aa0a006a5f364343aa0a006a8e3b4343aa0a004676394343aa0a005564370a43aa0a00558a3b4343aa0a006a6f384343aa0a006a7f3a1843800a0049833a1843800a008276424343aa0b006b8e456a43aa0b009a5f3f4343aa0b006b5f3f4343aa0b009a8b456a43aa0b006b76424343aa0b00825f3f4343aa0b00828d456a43aa0b009875424343aa0b0076823d1c1caa0b008e69404343aa0b008e813c5032aa0b0039ba472828000c0049aa472828000c0049ca472828000c002aca472828000c002ea8472828000c0049ba472828000c003ac9472828000c002ab5472828000c0051bb491028150d0056a8491028150d004aca491028150d0058c8491028150d004baf491028150d0056b2491028150d00";

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    struct Slot {
        address owner;
        uint64 bounty;
        uint64 hiddenAt;
        uint32 nonce;
        uint32 serial; // counts every hide in the room: tells one hide in a slot from the next
        uint64 hidBlock; // the block of the Hid event that carries this hider's skin
        euint128 skinKey; // the key to that skin, for seekers who found the hider's area (and for everyone once caught)
        euint8 region; // 0..127
        euint8 x; // grid steps
        euint8 z;
        euint8[4] paints; // head, torso, arms, legs: hue * 8 + shade
        euint8 patterns; // 2 bits per part: 0 plain, 1 stripes, 2 dots
        euint8 pose; // cosmetic, revealed with the rest when caught
        euint8 radius; // 1, 2 or 3 grid steps
        euint8[4] box; // x0, x1, z0, z1: a ball landing inside catches this hider
        euint8 tile; // (x >> 4) << 4 | z >> 4, for rustles
        euint8 zone; // the region's area, for scans
    }

    struct Seek {
        address seeker;
        bool resolved;
        uint64 createdAt;
        uint8 caughtMask; // cleartext after resolve
        uint256 nonces; // 6 x uint32 slot nonces at seek time
        euint8 encMask; // encrypted bitmask of caught slots, publicly decryptable
        euint8 rustles; // encrypted bitmask of balls that landed in a hider's tile, seeker only
    }

    struct Player {
        uint64 seeds;
        uint64 lastRefill;
        bool joined;
        uint8 slotPlusOne;
        uint32 catches;
        uint32 escapes;
        uint64 bestEscape;
        bool ticket; // paid to look, not fired yet
    }

    /// @dev What a seeker's looks have shown them of one slot: the hider's look where they looked into its area,
    ///      NOT_HERE in every field (and a zero key) where they have not.
    struct View {
        uint32 serial; // the hide this is a view of; another serial in the slot means a hider this seeker never saw
        euint8[9] look; // hide() input order
        euint128 skinKey;
    }

    Slot[MAX_SLOTS] private _slots;
    mapping(address => Player) private _players;
    Seek[] private _seeks;
    mapping(address => View[MAX_SLOTS]) private _views;

    struct Scan {
        address seeker;
        euint8[2] counts; // encrypted, readable by the seeker only
    }
    Scan[] private _scans;
    uint256 public pendingSeeks;
    /// @notice How many times anyone has hidden here.
    uint32 public hides;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event Joined(address indexed player, uint64 seeds);
    event Refilled(address indexed player, uint64 seeds);
    /// @param skin what only the eye cares about (exact stance, size, free-hand paint), encrypted in the browser with
    ///        the AES key whose FHE ciphertext the slot keeps. The contract never reads it.
    event Hid(address indexed player, uint8 indexed slot, uint32 nonce, uint32 serial, bytes skin);
    event Looked(address indexed seeker, uint8 targets, uint8 rooms);
    event Sought(uint256 indexed seekId, address indexed seeker, uint8 targets);
    event Scanned(uint256 indexed scanId, address indexed seeker, uint8 targets);
    event SeekResolved(uint256 indexed seekId, uint8 caughtMask);
    /// @param look handles in hide() input order (region, x, z, 4 paints, patterns, pose), now publicly decryptable.
    /// @param skinKey handle of the key to the skin in the Hid event of block hidBlock, now publicly decryptable too.
    event Caught(
        uint256 indexed seekId,
        address indexed seeker,
        address indexed hider,
        uint8 slot,
        uint64 bounty,
        bytes32[9] look,
        bytes32 skinKey,
        uint64 hidBlock,
        uint32 serial
    );
    event SeekCancelled(uint256 indexed seekId);
    /// @notice The house hid a Blendling in `slot`, asked by `by`. Its Hid event carries player HOUSE and no skin.
    event HouseHid(address indexed by, uint8 indexed slot);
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
    error SkinTooBig();
    error NoTicket();
    error BadLooks();
    error HouseFull();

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

    /// @notice Hide where you stand, with an encrypted paint job.
    /// @param look region, x, z, paint of head, torso, arms and legs, patterns (2 bits per part, head in the low bits),
    ///        pose. A position outside the claimed region can be caught by any ball anywhere, revealing nothing.
    /// @param skinKey the AES key of `skin`, encrypted like the rest. Seekers who look may decrypt it.
    /// @param skin encrypted bytes for the eye only (see Hid). Empty is fine.
    function hide(
        externalEuint8[] calldata look,
        externalEuint128 skinKey,
        bytes calldata skin,
        bytes calldata inputProof
    ) external {
        if (look.length != LOOK_INPUTS) revert BadLook();
        if (skin.length > MAX_SKIN) revert SkinTooBig();
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.slotPlusOne != 0) revert AlreadyHiding();
        if (p.seeds < HIDE_STAKE) revert NotEnoughSeeds();
        uint8 s = _freeSlot();
        Slot storage slot = _slots[s];

        slot.region = FHE.and(FHE.fromExternal(look[0], inputProof), uint8(REGIONS - 1));
        slot.x = FHE.fromExternal(look[1], inputProof);
        slot.z = FHE.fromExternal(look[2], inputProof);
        for (uint8 k = 0; k < PARTS; k++) slot.paints[k] = FHE.fromExternal(look[3 + k], inputProof);
        slot.patterns = FHE.fromExternal(look[7], inputProof);
        slot.pose = FHE.fromExternal(look[8], inputProof);
        slot.skinKey = FHE.fromExternal(skinKey, inputProof);
        _place(slot, _lookupRegion(slot.region));

        bytes32[9] memory hs = _lookHandles(slot);
        for (uint8 k = 0; k < LOOK_INPUTS; k++) {
            FHE.allowThis(euint8.wrap(hs[k]));
            FHE.allow(euint8.wrap(hs[k]), msg.sender);
        }
        FHE.allowThis(slot.radius);
        FHE.allow(slot.radius, msg.sender);
        FHE.allowThis(slot.skinKey);
        FHE.allow(slot.skinKey, msg.sender);
        for (uint8 k = 0; k < 4; k++) FHE.allowThis(slot.box[k]);
        FHE.allowThis(slot.tile);
        FHE.allowThis(slot.zone);

        p.seeds -= HIDE_STAKE;
        p.slotPlusOne = s + 1;
        slot.owner = msg.sender;
        slot.bounty = HIDE_STAKE;
        slot.hiddenAt = uint64(block.timestamp);
        slot.nonce += 1;
        hides += 1;
        slot.serial = hides;
        slot.hidBlock = uint64(block.number);

        emit Hid(msg.sender, s, slot.nonce, hides, skin);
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

    /// @notice Ask the house to hide a Blendling. Free; the house puts up the usual stake itself. The spot is drawn
    ///         with onchain FHE randomness and read out of SPOT_TABLE under encryption, so nobody learns it: not the
    ///         caller, not the deployer, not anyone reading the chain. Only a catch reveals it.
    function houseHide() external returns (uint8 s) {
        if (!_players[msg.sender].joined) revert NotJoined();
        uint8 house;
        for (uint8 i = 0; i < MAX_SLOTS; i++) if (_slots[i].owner == HOUSE) house++;
        if (house >= MAX_HOUSE) revert HouseFull();
        s = _freeSlot();
        Slot storage slot = _slots[s];

        euint64 spot = _lookupSpot(FHE.randEuint8(SPOTS));
        slot.x = FHE.asEuint8(spot);
        slot.z = FHE.asEuint8(FHE.shr(spot, uint8(8)));
        slot.region = FHE.asEuint8(FHE.shr(spot, uint8(16)));
        euint8 upper = FHE.asEuint8(FHE.shr(spot, uint8(24)));
        for (uint8 k = 0; k < 3; k++) slot.paints[k] = upper;
        slot.paints[3] = FHE.asEuint8(FHE.shr(spot, uint8(32)));
        slot.patterns = FHE.asEuint8(FHE.shr(spot, uint8(40)));
        slot.zone = FHE.asEuint8(FHE.shr(spot, uint8(48)));
        slot.pose = FHE.rem(FHE.randEuint8(), 6); // six cosmetic poses
        slot.skinKey = FHE.asEuint128(0); // no free-hand paint
        // Perfect paint on a spot inside its region: the smallest catch box.
        slot.radius = FHE.asEuint8(BASE_RADIUS);
        slot.box[0] = FHE.sub(slot.x, BASE_RADIUS);
        slot.box[1] = FHE.add(slot.x, BASE_RADIUS);
        slot.box[2] = FHE.sub(slot.z, BASE_RADIUS);
        slot.box[3] = FHE.add(slot.z, BASE_RADIUS);
        slot.tile = FHE.or(FHE.and(slot.x, uint8(0xf0)), FHE.shr(slot.z, TILE_SHIFT));

        bytes32[9] memory hs = _lookHandles(slot);
        for (uint8 k = 0; k < LOOK_INPUTS; k++) FHE.allowThis(euint8.wrap(hs[k]));
        FHE.allowThis(slot.radius);
        FHE.allowThis(slot.skinKey);
        for (uint8 k = 0; k < 4; k++) FHE.allowThis(slot.box[k]);
        FHE.allowThis(slot.tile);
        FHE.allowThis(slot.zone);

        slot.owner = HOUSE;
        slot.bounty = HIDE_STAKE;
        slot.hiddenAt = uint64(block.timestamp);
        slot.nonce += 1;
        hides += 1;
        slot.serial = hides;
        slot.hidBlock = uint64(block.number);

        emit Hid(HOUSE, s, slot.nonce, hides, "");
        emit HouseHid(msg.sender, s);
    }

    /// @notice How many Blendlings the house is hiding now.
    function houseHiding() external view returns (uint8 n) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) if (_slots[i].owner == HOUSE) n++;
    }

    // ------------------------------------------------------------------
    // Seeking
    // ------------------------------------------------------------------

    /// @notice Look into one to three areas of the house: pay the seek fee for each (it feeds everyone hiding) and
    ///         get to decrypt, for your eyes only, where the hiders in those areas stand and how they painted
    ///         themselves. Whether you spot them is up to you. Hiders elsewhere stay hidden from you too, and the
    ///         areas you chose stay yours: they are encrypted inputs, compared with each hider's encrypted area.
    ///         What earlier looks showed you of a hider stays shown. The ticket a look buys is good for one seek.
    /// @param areas the areas to look into (0..ZONES-1 each), encrypted. Any other number shows nobody.
    function lookIn(externalEuint8[] calldata areas, bytes calldata inputProof) external returns (uint8 targets) {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        uint256 rooms = areas.length;
        if (rooms == 0 || rooms > MAX_LOOKS) revert BadLooks();
        uint64 cost = SEEK_COST * uint64(rooms);
        if (p.seeds < cost) revert NotEnoughSeeds();
        euint8[] memory where = new euint8[](rooms);
        for (uint256 k = 0; k < rooms; k++) where[k] = FHE.fromExternal(areas[k], inputProof);
        euint8 dark = FHE.asEuint8(NOT_HERE);
        euint128 noKey = FHE.asEuint128(0);
        View[MAX_SLOTS] storage views = _views[msg.sender];
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            targets++;
            View storage v = views[i];
            bool again = v.serial == slot.serial; // seen at an earlier look: that stays
            ebool here = FHE.eq(slot.zone, where[0]);
            for (uint256 k = 1; k < rooms; k++) here = FHE.or(here, FHE.eq(slot.zone, where[k]));
            bytes32[9] memory hs = _lookHandles(slot);
            for (uint8 k = 0; k < LOOK_INPUTS; k++) {
                euint8 shown = FHE.select(here, euint8.wrap(hs[k]), again ? v.look[k] : dark);
                FHE.allowThis(shown);
                FHE.allow(shown, msg.sender);
                v.look[k] = shown;
            }
            euint128 key = FHE.select(here, slot.skinKey, again ? v.skinKey : noKey);
            FHE.allowThis(key);
            FHE.allow(key, msg.sender);
            v.skinKey = key;
            v.serial = slot.serial;
        }
        if (targets == 0) revert NothingToSeek();
        _payHiders(p, cost, targets);
        p.ticket = true;
        emit Looked(msg.sender, targets, uint8(rooms));
    }

    /// @notice Throw up to five encrypted paint balls with the ticket from lookIn(). shots[2k] = x, shots[2k+1] = z,
    ///         in grid steps. Unused balls land at (NO_SHOT, NO_SHOT) and never catch or rustle.
    function seek(externalEuint8[] calldata shots, bytes calldata inputProof) external returns (uint256 id) {
        if (shots.length != 2 * SHOTS) revert BadShots();
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (!p.ticket) revert NoTicket();

        euint8[SHOTS] memory sx;
        euint8[SHOTS] memory sz;
        euint8[SHOTS] memory st;
        for (uint8 k = 0; k < SHOTS; k++) {
            sx[k] = FHE.fromExternal(shots[2 * k], inputProof);
            sz[k] = FHE.fromExternal(shots[2 * k + 1], inputProof);
            st[k] = FHE.or(FHE.and(sx[k], uint8(0xf0)), FHE.shr(sz[k], TILE_SHIFT));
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
                hit = FHE.or(hit, _inSlotBox(slot.box, sx[k], sz[k]));
                rustle[k] = FHE.or(rustle[k], FHE.eq(slot.tile, st[k]));
            }
            caught = FHE.or(caught, FHE.select(hit, FHE.asEuint8(uint8(1) << i), FHE.asEuint8(0)));
        }
        if (targets == 0) revert NothingToSeek();

        euint8 rustles = FHE.asEuint8(0);
        for (uint8 k = 0; k < SHOTS; k++) {
            rustles = FHE.or(rustles, FHE.select(rustle[k], FHE.asEuint8(uint8(1) << k), FHE.asEuint8(0)));
        }

        // The fee was paid at lookIn(): this uses up the ticket.
        p.ticket = false;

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

    /// @notice Scan two encrypted areas. Returns, privately to the seeker, how many Blendlings hide in each.
    ///         Nobody learns which areas were scanned. Invalid area numbers count zero.
    function scan(externalEuint8 zoneA, externalEuint8 zoneB, bytes calldata inputProof) external returns (uint256 id) {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.seeds < SCAN_COST) revert NotEnoughSeeds();

        euint8[2] memory zones = [FHE.fromExternal(zoneA, inputProof), FHE.fromExternal(zoneB, inputProof)];
        euint8[2] memory counts = [FHE.asEuint8(0), FHE.asEuint8(0)];
        uint8 targets;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            targets++;
            for (uint8 k = 0; k < SCAN_ZONES; k++) {
                counts[k] = FHE.add(counts[k], FHE.asEuint8(FHE.eq(slot.zone, zones[k])));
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
            bytes32[9] memory look = _lookHandles(slot);
            for (uint8 k = 0; k < LOOK_INPUTS; k++) FHE.makePubliclyDecryptable(euint8.wrap(look[k]));
            FHE.makePubliclyDecryptable(slot.skinKey);
            slot.owner = address(0);
            slot.bounty = 0;
            emit Caught(id, sk.seeker, hider, i, bounty, look, euint128.unwrap(slot.skinKey), slot.hidBlock, slot.serial);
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
        returns (
            bool joined,
            uint64 seeds,
            uint64 lastRefill,
            int8 slot,
            uint32 catches,
            uint32 escapes,
            uint64 bestEscape,
            bool ticket
        )
    {
        Player storage p = _players[who];
        return (
            p.joined,
            p.seeds,
            p.lastRefill,
            int8(int256(uint256(p.slotPlusOne))) - 1,
            p.catches,
            p.escapes,
            p.bestEscape,
            p.ticket
        );
    }

    /// @notice look = handles in hide() input order (region, x, z, 4 paints, patterns, pose).
    function getSlot(
        uint8 i
    )
        external
        view
        returns (address owner, uint64 bounty, uint64 hiddenAt, uint32 nonce, bytes32[9] memory look, euint8 radius)
    {
        Slot storage s = _slots[i];
        return (s.owner, s.bounty, s.hiddenAt, s.nonce, _lookHandles(s), s.radius);
    }

    /// @notice Where a hider's skin is: the block of their Hid event, their serial in it, and the handle of its key
    ///         (decryptable by the hider and, once caught, by all; seekers get their own copy of the key in getView).
    function getSkin(uint8 i) external view returns (uint32 serial, uint64 hidBlock, euint128 skinKey) {
        Slot storage s = _slots[i];
        return (s.serial, s.hidBlock, s.skinKey);
    }

    /// @notice What a seeker's looks have shown them of slot i: handles only that seeker can decrypt. A hider they
    ///         have looked at reads as its real look and skin key; anyone else in the slot as NOT_HERE and a zero key.
    ///         serial tells which hide the view is of: if it is not the slot's current serial, the view is stale.
    function getView(address seeker, uint8 i) external view returns (uint32 serial, euint8[9] memory look, euint128 skinKey) {
        View storage v = _views[seeker][i];
        return (v.serial, v.look, v.skinKey);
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

    function _freeSlot() private view returns (uint8) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (_slots[i].owner == address(0)) return i;
        }
        revert RoomFull();
    }

    function _lookHandles(Slot storage s) private view returns (bytes32[9] memory h) {
        h[0] = euint8.unwrap(s.region);
        h[1] = euint8.unwrap(s.x);
        h[2] = euint8.unwrap(s.z);
        for (uint8 k = 0; k < PARTS; k++) h[3 + k] = euint8.unwrap(s.paints[k]);
        h[7] = euint8.unwrap(s.patterns);
        h[8] = euint8.unwrap(s.pose);
    }

    /// A colour (or pattern) a part is judged against, pre-split into hue and shade.
    struct Target {
        euint8 hue;
        euint8 shade;
        euint8 pattern;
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

    /// @dev Scores the paint job against the region and sets the catch box, the rustle tile and the area.
    ///      part error = min(circular hue distance + shade distance, 8) + 2 for a wrong pattern; legs are judged
    ///      against the surface, head, torso and arms against the backdrop. Outside the claimed region the error is
    ///      WORST and the box covers the whole map. radius = BASE_RADIUS + min(worst / 2, 2), all encrypted.
    function _place(Slot storage slot, euint64 r) private {
        euint8 pats = FHE.asEuint8(FHE.shr(r, uint8(48)));
        Target memory surface = _target(FHE.asEuint8(FHE.shr(r, uint8(32))), pats);
        Target memory backdrop = _target(FHE.asEuint8(FHE.shr(r, uint8(40))), FHE.shr(pats, uint8(2)));
        euint8 worst = _partError(slot.paints[3], FHE.shr(slot.patterns, uint8(6)), surface);
        for (uint8 k = 0; k < 3; k++) {
            euint8 pat = FHE.and(k == 0 ? slot.patterns : FHE.shr(slot.patterns, uint8(2 * k)), uint8(3));
            worst = FHE.max(worst, _partError(slot.paints[k], pat, backdrop));
        }
        ebool inside = _inBox(
            [
                FHE.asEuint8(r),
                FHE.asEuint8(FHE.shr(r, uint8(8))),
                FHE.asEuint8(FHE.shr(r, uint8(16))),
                FHE.asEuint8(FHE.shr(r, uint8(24)))
            ],
            slot.x,
            slot.z
        );
        worst = FHE.select(inside, worst, FHE.asEuint8(WORST));
        euint8 radius = FHE.add(FHE.min(FHE.shr(worst, uint8(1)), uint8(2)), BASE_RADIUS);
        slot.radius = radius;
        // Regions sit inside [8, 247], so the box never wraps.
        slot.box[0] = FHE.select(inside, FHE.sub(slot.x, radius), FHE.asEuint8(0));
        slot.box[1] = FHE.select(inside, FHE.add(slot.x, radius), FHE.asEuint8(255));
        slot.box[2] = FHE.select(inside, FHE.sub(slot.z, radius), FHE.asEuint8(0));
        slot.box[3] = FHE.select(inside, FHE.add(slot.z, radius), FHE.asEuint8(255));
        slot.tile = FHE.or(FHE.and(slot.x, uint8(0xf0)), FHE.shr(slot.z, TILE_SHIFT));
        slot.zone = FHE.asEuint8(FHE.shr(r, uint8(56)));
    }

    /// @dev box = x0, x1, z0, z1 (inclusive).
    function _inBox(euint8[4] memory box, euint8 x, euint8 z) private returns (ebool) {
        return FHE.and(FHE.and(FHE.ge(x, box[0]), FHE.le(x, box[1])), FHE.and(FHE.ge(z, box[2]), FHE.le(z, box[3])));
    }

    function _inSlotBox(euint8[4] storage box, euint8 x, euint8 z) private returns (ebool) {
        return FHE.and(FHE.and(FHE.ge(x, box[0]), FHE.le(x, box[1])), FHE.and(FHE.ge(z, box[2]), FHE.le(z, box[3])));
    }

    /// @dev Encrypted-index lookup into REGION_TABLE: a binary tree of selects over the 7 index bits (127 selects,
    ///      the bulk of hide()'s cost). One 64-bit tree fetches the whole region.
    function _lookupRegion(euint8 region) private returns (euint64) {
        bytes memory t = REGION_TABLE;
        euint64[] memory level = new euint64[](REGIONS);
        for (uint8 i = 0; i < REGIONS; i++) {
            uint256 o = 8 * uint256(i);
            uint64 v;
            for (uint8 b = 0; b < 8; b++) v |= uint64(uint8(t[o + b])) << (8 * b);
            level[i] = FHE.asEuint64(v);
        }
        uint256 n = REGIONS;
        for (uint8 b = 0; n > 1; b++) {
            ebool bit = FHE.ne(FHE.and(region, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }

    /// @dev Encrypted-index lookup into SPOT_TABLE, the same select tree as _lookupRegion.
    function _lookupSpot(euint8 index) private returns (euint64) {
        bytes memory t = SPOT_TABLE;
        euint64[] memory level = new euint64[](SPOTS);
        for (uint8 i = 0; i < SPOTS; i++) {
            uint256 o = 8 * uint256(i);
            uint64 v;
            for (uint8 b = 0; b < 8; b++) v |= uint64(uint8(t[o + b])) << (8 * b);
            level[i] = FHE.asEuint64(v);
        }
        uint256 n = SPOTS;
        for (uint8 b = 0; n > 1; b++) {
            ebool bit = FHE.ne(FHE.and(index, uint8(1) << b), uint8(0));
            n /= 2;
            for (uint256 j = 0; j < n; j++) level[j] = FHE.select(bit, level[2 * j + 1], level[2 * j]);
        }
        return level[0];
    }
}
