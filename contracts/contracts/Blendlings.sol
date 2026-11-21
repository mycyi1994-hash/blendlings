// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Blendlings: asynchronous hide-and-seek in an encrypted garden
/// @notice Players hatch a chameleon-like Blendling with an encrypted random skin colour, hide it on a
///         7x7 garden, and earn seeds while it stays hidden. Seekers send encrypted probes. Nobody,
///         including the deployer, can read where a Blendling hides. A probe only reveals which
///         slots it caught, verified with a KMS decryption proof.
/// @dev    Not audited. Testnet game with non-transferable points ("seeds").
contract Blendlings is ZamaEthereumConfig {
    // ------------------------------------------------------------------
    // Rules
    // ------------------------------------------------------------------

    uint8 public constant SIZE = 7;
    uint8 public constant TILES = 49;
    uint8 public constant MAX_SLOTS = 8;
    uint8 public constant TERRAINS = 4; // 0 Leaf, 1 Bloom, 2 Stone, 3 Sand

    uint64 public constant START_SEEDS = 300;
    uint64 public constant REFILL_SEEDS = 150;
    uint64 public constant REFILL_COOLDOWN = 6 hours;
    uint64 public constant HIDE_STAKE = 50;
    uint64 public constant PEEK_COST = 10; // catches exposed Blendlings, rustles camouflaged ones
    uint64 public constant POUNCE_COST = 30; // catches anything on the tile
    uint64 public constant PROBE_TIMEOUT = 15 minutes;

    /// @notice Public garden layout, row by row. Digit = terrain of that tile.
    bytes public constant LAYOUT = "0011002011102200102202002200220001133001103333001";

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    struct Slot {
        address owner;
        uint64 bounty;
        uint64 hiddenAt;
        uint32 nonce; // increments every time the slot is (re)used
        euint8 tile; // encrypted tile index 0..48
        euint8 skin; // encrypted skin colour 0..3
        ebool blended; // encrypted: skin matches the terrain of the tile
    }

    struct Probe {
        address seeker;
        bool pounce;
        bool resolved;
        uint64 createdAt;
        uint8 caughtMask; // cleartext after resolve
        uint256 nonces; // 8 x uint32 slot nonces at probe time
        euint8 encMask; // encrypted bitmask of caught slots (publicly decryptable)
        ebool rustle; // encrypted, readable by the seeker only
    }

    struct Player {
        uint64 seeds;
        uint64 lastRefill;
        bool joined;
        bool hasEgg; // hatched skin waiting to be hidden
        uint8 slotPlusOne; // 0 = not hiding
        uint32 catches;
        uint32 escapes;
        uint64 bestEscape;
        euint8 eggSkin;
    }

    uint64[TERRAINS] public terrainMask;
    Slot[MAX_SLOTS] private _slots;
    mapping(address => Player) private _players;
    Probe[] private _probes;
    uint256 public pendingProbes;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event Joined(address indexed player, uint64 seeds);
    event Refilled(address indexed player, uint64 seeds);
    event Hatched(address indexed player);
    event Hid(address indexed player, uint8 indexed slot, uint32 nonce);
    event Probed(uint256 indexed probeId, address indexed seeker, bool pounce, uint8 victims);
    event ProbeResolved(uint256 indexed probeId, uint8 caughtMask);
    event Caught(
        uint256 indexed probeId,
        address indexed seeker,
        address indexed hider,
        uint8 slot,
        uint64 bounty,
        euint8 tile,
        euint8 skin
    );
    event ProbeCancelled(uint256 indexed probeId);
    event SlippedAway(address indexed player, uint8 indexed slot, uint64 bounty);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------

    error AlreadyJoined();
    error NotJoined();
    error NotEnoughSeeds();
    error RefillNotReady();
    error AlreadyHiding();
    error EggAlreadyHatched();
    error NoEgg();
    error GardenFull();
    error NotHiding();
    error NothingToSeek();
    error ProbesPending();
    error UnknownProbe();
    error AlreadyResolved();
    error ProbeNotStale();

    constructor() {
        bytes memory layout = LAYOUT;
        require(layout.length == TILES, "layout");
        for (uint8 i = 0; i < TILES; i++) {
            uint8 t = uint8(layout[i]) - 48;
            require(t < TERRAINS, "terrain");
            terrainMask[t] |= uint64(1) << i;
        }
    }

    // ------------------------------------------------------------------
    // Seeds
    // ------------------------------------------------------------------

    /// @notice One-time starter seeds.
    function join() external {
        Player storage p = _players[msg.sender];
        if (p.joined) revert AlreadyJoined();
        p.joined = true;
        p.seeds = START_SEEDS;
        p.lastRefill = uint64(block.timestamp);
        emit Joined(msg.sender, START_SEEDS);
    }

    /// @notice Top up when you run dry, at most once per cooldown.
    function refill() external {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.seeds >= POUNCE_COST || block.timestamp < p.lastRefill + REFILL_COOLDOWN) revert RefillNotReady();
        p.seeds += REFILL_SEEDS;
        p.lastRefill = uint64(block.timestamp);
        emit Refilled(msg.sender, REFILL_SEEDS);
    }

    // ------------------------------------------------------------------
    // Hiding
    // ------------------------------------------------------------------

    /// @notice Draw an encrypted random skin colour. Only you can decrypt it.
    function hatch() external {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        if (p.slotPlusOne != 0) revert AlreadyHiding();
        if (p.hasEgg) revert EggAlreadyHatched();
        euint8 skin = FHE.randEuint8(TERRAINS);
        FHE.allowThis(skin);
        FHE.allow(skin, msg.sender);
        p.eggSkin = skin;
        p.hasEgg = true;
        emit Hatched(msg.sender);
    }

    /// @notice Hide your hatched Blendling on an encrypted tile.
    /// @dev    Out-of-range tiles are clamped to tile 0 without revealing anything.
    function hide(externalEuint8 encTile, bytes calldata inputProof) external {
        Player storage p = _players[msg.sender];
        if (!p.hasEgg) revert NoEgg();
        if (p.seeds < HIDE_STAKE) revert NotEnoughSeeds();
        uint8 s = _freeSlot();

        euint8 tile = FHE.fromExternal(encTile, inputProof);
        tile = FHE.select(FHE.lt(tile, TILES), tile, FHE.asEuint8(0));

        euint8 skin = p.eggSkin;
        euint64 mask = FHE.select(
            FHE.eq(skin, 0),
            FHE.asEuint64(terrainMask[0]),
            FHE.select(
                FHE.eq(skin, 1),
                FHE.asEuint64(terrainMask[1]),
                FHE.select(FHE.eq(skin, 2), FHE.asEuint64(terrainMask[2]), FHE.asEuint64(terrainMask[3]))
            )
        );
        ebool blended = FHE.eq(FHE.and(FHE.shr(mask, tile), uint64(1)), uint64(1));

        FHE.allowThis(tile);
        FHE.allow(tile, msg.sender);
        FHE.allowThis(skin);
        FHE.allow(skin, msg.sender);
        FHE.allowThis(blended);
        FHE.allow(blended, msg.sender);

        p.seeds -= HIDE_STAKE;
        p.hasEgg = false;
        p.slotPlusOne = s + 1;

        Slot storage slot = _slots[s];
        slot.owner = msg.sender;
        slot.bounty = HIDE_STAKE;
        slot.hiddenAt = uint64(block.timestamp);
        slot.nonce += 1;
        slot.tile = tile;
        slot.skin = skin;
        slot.blended = blended;

        emit Hid(msg.sender, s, slot.nonce);
    }

    /// @notice Leave the garden with your bounty. Your hiding spot is never revealed.
    function slipAway() external {
        Player storage p = _players[msg.sender];
        if (p.slotPlusOne == 0) revert NotHiding();
        if (pendingProbes != 0) revert ProbesPending();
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

    /// @notice Search one encrypted tile.
    /// @param pounce false = peek (cheap; catches exposed Blendlings, privately rustles on camouflaged ones),
    ///               true  = pounce (expensive; catches every Blendling on the tile).
    function probe(externalEuint8 encTile, bytes calldata inputProof, bool pounce) external returns (uint256 id) {
        Player storage p = _players[msg.sender];
        if (!p.joined) revert NotJoined();
        uint64 cost = pounce ? POUNCE_COST : PEEK_COST;
        if (p.seeds < cost) revert NotEnoughSeeds();

        euint8 tile = FHE.fromExternal(encTile, inputProof);

        euint8 caught = FHE.asEuint8(0);
        ebool rustle = FHE.asEbool(false);
        uint256 nonces;
        uint8 victims;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            victims++;
            nonces |= uint256(slot.nonce) << (32 * i);
            ebool here = FHE.eq(slot.tile, tile);
            ebool hit;
            if (pounce) {
                hit = here;
            } else {
                hit = FHE.and(here, FHE.not(slot.blended));
                rustle = FHE.or(rustle, FHE.and(here, slot.blended));
            }
            caught = FHE.or(caught, FHE.select(hit, FHE.asEuint8(uint8(1) << i), FHE.asEuint8(0)));
        }
        if (victims == 0) revert NothingToSeek();

        // Probe fees feed the bounties of everyone still hiding.
        p.seeds -= cost;
        uint64 share = cost / victims;
        uint64 dust = cost - share * victims;
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            Slot storage slot = _slots[i];
            if (slot.owner == address(0) || slot.owner == msg.sender) continue;
            slot.bounty += share + dust;
            dust = 0;
        }

        FHE.allowThis(caught);
        FHE.makePubliclyDecryptable(caught);
        FHE.allowThis(rustle);
        FHE.allow(rustle, msg.sender);

        id = _probes.length;
        _probes.push(
            Probe({
                seeker: msg.sender,
                pounce: pounce,
                resolved: false,
                createdAt: uint64(block.timestamp),
                caughtMask: 0,
                nonces: nonces,
                encMask: caught,
                rustle: rustle
            })
        );
        pendingProbes += 1;
        emit Probed(id, msg.sender, pounce, victims);
    }

    /// @notice Settle a probe with the KMS public decryption of its caught-mask. Anyone can call it.
    function resolveProbe(uint256 id, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external {
        if (id >= _probes.length) revert UnknownProbe();
        Probe storage pr = _probes[id];
        if (pr.resolved) revert AlreadyResolved();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(pr.encMask);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
        uint8 mask = abi.decode(abiEncodedCleartexts, (uint8));

        pr.resolved = true;
        pr.caughtMask = mask;
        pendingProbes -= 1;

        Player storage seeker = _players[pr.seeker];
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (mask & (uint8(1) << i) == 0) continue;
            Slot storage slot = _slots[i];
            // Slot nonce must match: a hider who left and was replaced is not caught retroactively.
            if (slot.owner == address(0) || uint32(pr.nonces >> (32 * i)) != slot.nonce) continue;
            address hider = slot.owner;
            uint64 bounty = slot.bounty;
            seeker.seeds += bounty;
            seeker.catches += 1;
            _players[hider].slotPlusOne = 0;
            // The caught Blendling's spot and skin become public: the reveal moment.
            FHE.makePubliclyDecryptable(slot.tile);
            FHE.makePubliclyDecryptable(slot.skin);
            slot.owner = address(0);
            slot.bounty = 0;
            emit Caught(id, pr.seeker, hider, i, bounty, slot.tile, slot.skin);
        }
        emit ProbeResolved(id, mask);
    }

    /// @notice Drop a probe nobody resolved in time, so hiders are not locked in. Fee is not refunded.
    function cancelStaleProbe(uint256 id) external {
        if (id >= _probes.length) revert UnknownProbe();
        Probe storage pr = _probes[id];
        if (pr.resolved) revert AlreadyResolved();
        if (block.timestamp < pr.createdAt + PROBE_TIMEOUT) revert ProbeNotStale();
        pr.resolved = true;
        pendingProbes -= 1;
        emit ProbeCancelled(id);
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
            bool hasEgg,
            int8 slot,
            uint32 catches,
            uint32 escapes,
            uint64 bestEscape
        )
    {
        Player storage p = _players[who];
        return (
            p.joined,
            p.seeds,
            p.lastRefill,
            p.hasEgg,
            int8(int256(uint256(p.slotPlusOne))) - 1,
            p.catches,
            p.escapes,
            p.bestEscape
        );
    }

    function getEggSkin(address who) external view returns (euint8) {
        return _players[who].eggSkin;
    }

    function getSlot(
        uint8 i
    )
        external
        view
        returns (address owner, uint64 bounty, uint64 hiddenAt, uint32 nonce, euint8 tile, euint8 skin, ebool blended)
    {
        Slot storage s = _slots[i];
        return (s.owner, s.bounty, s.hiddenAt, s.nonce, s.tile, s.skin, s.blended);
    }

    function getSlots() external view returns (address[MAX_SLOTS] memory owners, uint64[MAX_SLOTS] memory bounties, uint64[MAX_SLOTS] memory hiddenAt) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            owners[i] = _slots[i].owner;
            bounties[i] = _slots[i].bounty;
            hiddenAt[i] = _slots[i].hiddenAt;
        }
    }

    function probeCount() external view returns (uint256) {
        return _probes.length;
    }

    function getProbe(
        uint256 id
    )
        external
        view
        returns (
            address seeker,
            bool pounce,
            bool resolved,
            uint64 createdAt,
            uint8 caughtMask,
            euint8 encMask,
            ebool rustle
        )
    {
        Probe storage pr = _probes[id];
        return (pr.seeker, pr.pounce, pr.resolved, pr.createdAt, pr.caughtMask, pr.encMask, pr.rustle);
    }

    function terrainAt(uint8 tile) external pure returns (uint8) {
        bytes memory layout = LAYOUT;
        return uint8(layout[tile]) - 48;
    }

    // ------------------------------------------------------------------
    // Internal
    // ------------------------------------------------------------------

    function _freeSlot() private view returns (uint8) {
        for (uint8 i = 0; i < MAX_SLOTS; i++) {
            if (_slots[i].owner == address(0)) return i;
        }
        revert GardenFull();
    }
}
