// Two languages: English and Korean. The language is fixed when the page loads (the switch reloads the page), so
// plain constants can hold translated text. Tests and scripts (no document) always read English.
export type Lang = "en" | "ko";
const KEY = "blendlings:lang";

function pick(): Lang {
  if (typeof document === "undefined" || typeof location === "undefined") return "en";
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "ko" || q === "en") return q;
    const saved = localStorage.getItem(KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch {
    /* no storage: fall through to the browser's language */
  }
  return typeof navigator !== "undefined" && /^ko\b/i.test(navigator.language ?? "") ? "ko" : "en";
}

export const LANG: Lang = pick();

/** The English text, or the Korean one when the page is in Korean. */
export function L(en: string, ko: string): string;
export function L<T>(en: T, ko: T): T;
export function L<T>(en: T, ko: T): T {
  return LANG === "ko" ? ko : en;
}

/** Switch the language: remembered in this browser, and the page reloads in it. */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  const u = new URL(location.href);
  u.searchParams.delete("lang");
  if (u.toString() === location.href) location.reload();
  else location.replace(u.toString());
}

/** A word with the Korean particle that fits its last sound: josa("거실", "을", "를") is "거실을". */
export function josa(word: string, closed: string, open: string) {
  const c = word.charCodeAt(word.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return word + ((c - 0xac00) % 28 ? closed : open);
  if (c >= 48 && c <= 57) return word + ("013678".includes(word[word.length - 1]) ? closed : open);
  return word + open;
}

// Names the maps and the kit define in English (areas, floors, body parts, poses, patterns).
const NAMES: Record<string, string> = {
  "The House": "집",
  // areas
  "Living room": "거실",
  Kitchen: "주방",
  Hallway: "복도",
  Bedroom: "침실",
  Bathroom: "욕실",
  "Kids' room": "아이 방",
  "Garage & drive": "차고·진입로",
  "Shed & woodpile": "창고·장작더미",
  Patio: "테라스",
  "Lawn & playhouse": "잔디밭·놀이집",
  "Pond & orchard": "연못·과수원",
  "Veg garden": "텃밭",
  "Neighbours' house": "이웃집",
  "Pool garden": "수영장 정원",
  "Street west": "서쪽 길",
  "Street east": "동쪽 길",
  Playground: "놀이터",
  "Woods & camp": "숲·캠프장",
  "Corner shop": "모퉁이 가게",
  Basement: "지하실",
  "Wine cellar": "와인 저장고",
  Underpass: "지하도",
  // floors
  Floor: "바닥",
  "Living room rug": "거실 러그",
  "Reading rug": "독서 러그",
  Floorboards: "마룻바닥",
  "Kitchen rug": "주방 러그",
  Doormat: "현관 매트",
  "Floor tiles": "바닥 타일",
  "Hall runner": "복도 러너",
  "Bedroom rug": "침실 러그",
  Carpet: "카펫",
  "Bath mat": "욕실 매트",
  "Puzzle mat": "퍼즐 매트",
  Driveway: "진입로",
  Concrete: "콘크리트 바닥",
  Grass: "풀밭",
  "Deck boards": "데크",
  Lawn: "잔디밭",
  "Playhouse floor": "놀이집 바닥",
  "Garden path": "정원 길",
  "Greenhouse gravel": "온실 자갈",
  "Pumpkin patch": "호박밭",
  "Shaggy rug": "털 러그",
  "Drop cloth": "작업 천",
  "Pool floor": "수영장 바닥",
  "Pool deck": "수영장 데크",
  "Hut floor": "오두막 바닥",
  "Zebra crossing": "횡단보도",
  Road: "도로",
  "Drain cover": "배수구 덮개",
  "Safety mat": "안전 매트",
  "Leaf litter": "낙엽 더미",
  "Shop mat": "가게 매트",
  "Boiler room floor": "보일러실 바닥",
  "Cellar flagstones": "저장고 돌바닥",
  "Busker's mat": "버스커 매트",
  // backdrops
  "TV cabinet": "TV 장",
  "Folding screen": "병풍",
  "Kitchen panelling": "주방 벽판",
  "Hall panelling": "복도 벽판",
  "Shower curtain": "샤워 커튼",
  Vanity: "세면대",
  "Red car": "빨간 차",
  "Shed shelves": "창고 선반",
  Barbecue: "바비큐 그릴",
  "Rose bush": "장미 덤불",
  "Park bench back": "벤치 등받이",
  "Tomato plants": "토마토 덩굴",
  "Bed boards": "화단 판자",
  Hedge: "산울타리",
  Fireplace: "벽난로",
  "Pool tiles": "수영장 타일",
  "Laurel hedge": "월계수 울타리",
  Hammock: "해먹",
  "Hut curtain": "오두막 커튼",
  "Bus stop bench back": "정류장 벤치 등받이",
  "Litter bin": "쓰레기통",
  "Park hedge": "공원 울타리",
  Tent: "텐트",
  "Drying sheets": "널어 둔 이불",
  Barrel: "오크통",
  "Wine rack": "와인 선반",
  "Underpass tiles": "지하도 타일",
  "Vending machine": "자판기",
  // the kit
  Head: "머리",
  Torso: "몸통",
  Arms: "팔",
  Legs: "다리",
  Stand: "서기",
  Crouch: "웅크리기",
  Sit: "앉기",
  Star: "별 모양",
  Curl: "말기",
  Lie: "눕기",
  Plain: "민무늬",
  Stripes: "줄무늬",
  Dots: "물방울",
};

/** A map or kit name in the page's language (English names without a translation stay as they are). */
export const tr = (name: string) => (LANG === "ko" ? (NAMES[name] ?? name) : name);

// ------------------------------------------------------------------ messages from the game's lower layers
// Progress lines, errors and the room's news are written in English where they happen (the contract client, the
// practice rules). msg() puts them in the page's language where they are shown.
const SAID: Record<string, string> = {
  // progress
  Refill: "충전 중…",
  Hiding: "숨는 중…",
  Looking: "들여다보는 중…",
  Settling: "정산 중…",
  Scanning: "스캔 중…",
  "Slipping away": "빠져나가는 중…",
  Connecting: "연결 중…",
  Join: "참가 중…",
  Hide: "숨는 중…",
  Look: "들여다보는 중…",
  Seek: "찾는 중…",
  Scan: "스캔 중…",
  "Slip away": "빠져나가는 중…",
  Settle: "정산 중…",
  "Encrypting your spot, paint and pose…": "위치, 색칠, 포즈를 암호화하는 중…",
  "Hiding…": "숨는 중…",
  "Looking in, for your eyes only…": "나만 볼 수 있게 들여다보는 중…",
  "Encrypting your shots…": "쏜 볼을 암호화하는 중…",
  "Checking every hiding spot under encryption…": "암호화된 채로 모든 숨은 자리를 확인하는 중…",
  "Encrypting the areas…": "구역을 암호화하는 중…",
  "Counting hiders under encryption…": "암호화된 채로 숨은 사람 수를 세는 중…",
  "Sneaking out…": "몰래 빠져나가는 중…",
  "Refreshing the room…": "방 상태를 새로 읽는 중…",
  "Confirm in your wallet…": "지갑에서 확인을 눌러 주세요…",
  "Checking the contract…": "컨트랙트를 확인하는 중…",
  "Reading the room…": "방 상태를 읽는 중…",
  "Waiting for the block…": "블록을 기다리는 중…",
  "Encrypting where you stand, your paint and pose in the browser…": "서 있는 자리, 색칠, 포즈를 브라우저에서 암호화하는 중…",
  "Hiding… the chain only sees ciphertext": "숨는 중… 체인에는 암호문만 보여요",
  "Encrypting which areas you look into…": "들여다볼 구역을 암호화하는 중…",
  "Encrypting which area you look into…": "들여다볼 구역을 암호화하는 중…",
  "Looking in… the chain does not learn where": "들여다보는 중… 어디를 보는지 체인은 몰라요",
  "Decrypting who hides here, for your eyes only…": "여기 숨은 사람을 나만 볼 수 있게 복호화하는 중…",
  "Encrypting your paint balls…": "페인트 볼을 암호화하는 중…",
  "Checking every hider under encryption…": "암호화된 채로 숨은 사람을 모두 확인하는 중…",
  "Waiting for the decryption proof…": "복호화 증명을 기다리는 중…",
  "Settle the result (confirm in wallet)…": "결과 정산 (지갑에서 확인)…",
  "Verifying the proof onchain…": "온체인에서 증명을 검증하는 중…",
  "Revealing what you caught…": "잡은 블렌들링을 공개하는 중…",
  "Reading your private rustles…": "나만 보는 근접 기록을 읽는 중…",
  "Encrypting the areas you scan…": "스캔할 구역을 암호화하는 중…",
  "Reading your private result…": "나만 보는 결과를 읽는 중…",
  "Building the house": "집 짓는 중",
  "Building the atelier": "작업실 짓는 중",
  "Fetching your Blendling": "블렌들링 데려오는 중",
  "Warming up the lights": "조명 켜는 중",
  "Opening the door": "문 여는 중",
  // errors
  "Connect your wallet first.": "먼저 지갑을 연결하세요.",
  "No browser wallet found. Install OKX Wallet, MetaMask or Rabby.": "브라우저 지갑을 찾지 못했어요. OKX Wallet, MetaMask, Rabby 중 하나를 설치하세요.",
  "Switch your wallet to the Sepolia network and try again.": "지갑을 Sepolia 네트워크로 바꾸고 다시 시도하세요.",
  "This contract was built for another version of the map. Deploy a fresh one from the deploy page, or play the bot match.": "이 컨트랙트는 다른 버전의 지도로 만들어졌어요. 배포 페이지에서 새로 배포하거나 봇전으로 플레이하세요.",
  "This contract is an older version of the game. Deploy a fresh one from the deploy page, or play the bot match.": "이 컨트랙트는 게임의 이전 버전이에요. 배포 페이지에서 새로 배포하거나 봇전으로 플레이하세요.",
  "You have already joined.": "이미 참가했어요.",
  "Join the game first.": "먼저 게임에 참가하세요.",
  "Not enough seeds for that.": "씨앗이 모자라요.",
  "Your daily seeds are not ready yet.": "충전 씨앗은 아직 준비되지 않았어요.",
  "You already have a Blendling hiding.": "이미 숨어 있는 블렌들링이 있어요.",
  "The house is full right now. Try again in a little while.": "지금은 집이 꽉 찼어요. 조금 뒤에 다시 해 보세요.",
  "You have no Blendling hiding.": "숨어 있는 블렌들링이 없어요.",
  "Nobody else is hiding right now.": "지금은 다른 사람이 숨어 있지 않아요.",
  "Look into a room first: a look is what buys your five balls.": "먼저 방을 들여다보세요. 들여다봐야 볼 다섯 개를 받아요.",
  "A look opens one to three areas at a time.": "한 번에 한 곳에서 세 곳까지 들여다볼 수 있어요.",
  "That is more brush paint than a hide can carry. Wipe some and try again.": "붓칠이 너무 많아서 담을 수 없어요. 조금 지우고 다시 해 보세요.",
  "A seek on your Blendling is still being checked. Try again in a minute.": "내 블렌들링에 대한 판정이 아직 진행 중이에요. 잠시 뒤에 다시 해 보세요.",
  "That seek does not exist.": "그런 찾기 기록이 없어요.",
  "That seek is already settled.": "이미 정산된 찾기예요.",
  "That seek is still being checked.": "아직 판정 중인 찾기예요.",
  "Those shots are not valid.": "쏜 볼이 올바르지 않아요.",
  "That paint job is not valid.": "색칠이 올바르지 않아요.",
  "Stay hidden a little longer before slipping away.": "조금 더 숨어 있어야 빠져나갈 수 있어요.",
  "You cancelled the transaction in your wallet.": "지갑에서 거래를 취소했어요.",
  "You declined the signature in your wallet. It is asked once, so this site can decrypt your own values.": "지갑에서 서명을 거절했어요. 내 값을 복호화하려면 서명이 한 번 필요해요.",
  "The Zama relayer did not answer. Check your connection and try again.": "Zama 릴레이어가 응답하지 않았어요. 연결을 확인하고 다시 해 보세요.",
  "The chain has not let this wallet read that value yet. Try again in a moment.": "체인이 아직 이 지갑에 그 값을 읽을 권한을 주지 않았어요. 잠시 뒤 다시 해 보세요.",
  "This wallet has no Sepolia ETH to pay for gas. Get some from a faucet (it is free), then try again.": "이 지갑에 가스로 쓸 Sepolia ETH가 없어요. faucet에서 무료로 받은 뒤 다시 해 보세요.",
  "You still have seeds.": "아직 씨앗이 남아 있어요.",
  "Already hiding.": "이미 숨어 있어요.",
  "The room is full. Wait for someone to leave or be caught.": "방이 꽉 찼어요. 누가 떠나거나 잡힐 때까지 기다리세요.",
  "Not enough seeds to hide.": "숨을 씨앗이 모자라요.",
  "Not enough seeds.": "씨앗이 모자라요.",
  "Scan one or two areas.": "한 곳이나 두 곳을 스캔하세요.",
  "Look into 1 to 3 areas.": "한 곳에서 세 곳까지 들여다보세요.",
  "Fire 1 to 5 shots.": "볼은 1개에서 5개까지 쏠 수 있어요.",
  "Look into the room first.": "먼저 방을 들여다보세요.",
  "Not hiding.": "숨어 있지 않아요.",
  "A seeker": "어느 술래",
};
const LOWER = new Map(Object.entries(NAMES).map(([en, ko]) => [en.toLowerCase(), ko]));
const who = (n: string) => (n === "You" ? "내가" : `${n} 님이`);
const place = (n: string | undefined) => (n ? `${LOWER.get(n.toLowerCase()) ?? n}에서 ` : "");
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(.+) vanished into the room\.$/, (m) => `${who(m[1])} 방 안으로 사라졌어요.`],
  [/^(.+) looked into a room\.$/, (m) => `${who(m[1])} 방을 들여다봤어요.`],
  [/^(.+) fired a round of paint shots\.$/, (m) => `${who(m[1])} 페인트 볼을 쐈어요.`],
  [/^(.+) scanned two areas\.$/, (m) => `${who(m[1])} 두 구역을 스캔했어요.`],
  [/^You scanned (.+)\.$/, (m) => `스캔한 곳: ${m[1].split(" and ").map((n) => NAMES[n] ?? n).join(", ")}`],
  [/^(.+) slipped away with (\d+) seeds\.( Their spot stays secret forever\.)?$/, (m) => `${who(m[1])} 씨앗 ${m[2]}개를 들고 빠져나갔어요.${m[3] ? " 숨은 자리는 영원히 비밀이에요." : ""}`],
  [/^(.+) splattered (.+)'s Blendling(?: on the (.+?))? (?:for|and took) (\d+) seeds\.$/, (m) => `${who(m[1])} ${place(m[3])}${m[2] === "You" ? "내" : `${m[2]} 님의`} 블렌들링을 맞혀 씨앗 ${m[4]}개를 가져갔어요.`],
  [/^(.+) fired (\d+) paint shots and hit nobody\. Every hider earned a little\.$/, (m) => `${who(m[1])} 페인트 볼 ${m[2]}개를 쐈지만 아무도 못 맞혔어요. 숨은 사람들이 조금씩 벌었어요.`],
  [/^(.+) opens\. (\d+) Blendlings are already hiding somewhere\.$/, (m) => `${NAMES[m[1]] ?? m[1]} 문이 열렸어요. 블렌들링 ${m[2]}명이 이미 어딘가 숨어 있어요.`],
  [/^You picked up (\d+) fresh seeds\.$/, (m) => `새 씨앗 ${m[1]}개를 받았어요.`],
  [/^Decrypting seek #(\d+)…$/, (m) => `찾기 #${m[1]} 복호화 중…`],
  [/^There is no contract at (.+) on Sepolia\./, (m) => `Sepolia의 ${m[1]} 주소에 컨트랙트가 없어요. 링크를 확인하거나, 배포 페이지에서 배포하거나, 봇전으로 플레이하세요.`],
  [/^(.+) is not a Blendlings contract\./, (m) => `${m[1]} 주소는 Blendlings 컨트랙트가 아니에요. 링크를 확인하거나, 배포 페이지에서 배포하거나, 봇전으로 플레이하세요.`],
];

/** A progress line, an error or a line of the room's news in the page's language (unknown text stays as it is). */
export function msg(text: string): string {
  if (LANG !== "ko") return text;
  const hit = SAID[text];
  if (hit) return hit;
  for (const [re, say] of PATTERNS) {
    const m = text.match(re);
    if (m) return say(m);
  }
  return text;
}
