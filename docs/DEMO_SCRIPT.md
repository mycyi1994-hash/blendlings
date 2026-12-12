# 3-minute demo script

A real person on camera or voice (AI video or voice is not accepted). Screen-record the live Sepolia app (`?live`)
with two wallets in two browser windows. For B-roll, practice mode with `?seed=11` is reproducible, and seeking there
shows the bots standing in their paint.

> 녹화 전 준비: 지갑 A(숨는 사람)와 지갑 B(찾는 사람)를 각각 다른 브라우저 창에 연결해 두기. 둘 다 Sepolia ETH와
> 씨앗(Join)이 있어야 해. 찾기는 결과까지 30~60초 걸리니, 그 부분은 편집으로 줄여도 돼.

**0:00 – 0:20 · Hook**

"Hide-and-seek can't exist on a blockchain: the moment you hide, anyone with a block explorer knows where you are.
This is Blendlings. You paint yourself to vanish. The chain can't see you. A seeker can, if they pay you for the
look, and if their eyes are good enough."

> 타이틀 화면(집 전경이 천천히 도는 화면)을 보여주면서 말하기.

**0:20 – 1:15 · Hide (wallet A)**

Click Hide. "Two minutes to hide. I'm a little mannequin, and the whole house is the board: the living room, the
kitchen, the bedrooms, the basement, the garden. I can climb any wall; furniture is just scenery." Walk in through the front door (you play
over the shoulder; V looks through your own eyes).

Stop in the middle of the living room floor. "No hiding spots to find: I hide wherever I stand. The gold ring says
this floor counts." Press E (or tap *Hide on the floorboards*): the paint dock opens.

"First the base coat: my legs like the floor, the rest like what's behind me." Press *Pick* and click the floor under
you, pick *Stripes*, then *All* copies it to every part. Watch the meter go from Sloppy to Good or Perfect: "The
contract scores this under encryption. The better it matches, the closer a ball has to land to get me."

Pick the *Brush* in the tool row. "And now the part that fools the eye." Draw the dark seams between the floorboards down your body
with the Line tool, pour the paint bucket into one patch and dust the spray over it; show Undo once. "Right on my
body." Turn with A/D, press *Mini*: "I can turn, and I
can shrink." Open the pose button and pick *Crouch*. Click *Hide here*. "Where I stand and my base coat are encrypted
in the browser. My brush paint is sealed with a key that goes onchain encrypted too."

Back on the title screen, show your hiding card, then open the room panel (bottom right) and switch on *Show what
the chain sees*: "This is all anyone else gets."

> 거실 한가운데 마룻바닥(floorboards)이 시연하기 좋아(줄무늬라 Stripes로 맞추기 쉬움). Pick으로 바닥색을 찍고 All로
> 온몸에 입힌 뒤, Brush로 바꿔서 마루 틈 같은 어두운 줄을 몸에 직접 그려. Mini와 방향 돌리기도 한 번씩 보여주기.
> 숨은 뒤 오른쪽 아래 버튼 → "Show what the chain sees"를 켜면 빈 집만 보여. 이게 체인이 보는 전부라고 말하기.

**1:15 – 2:10 · Seek (wallet B)**

"Now I'm a seeker." Press Seek and walk in. "The house looks empty, and for me it is: I haven't paid for anything
yet." Point at the hallway, press E (Look in the hallway) and confirm. "Fifteen seeds to everyone hiding. Nobody here.
The contract compared, on ciphertext, the area I asked for with the area each hider stands in. It doesn't know which
area I asked for either." Point into the living room, press E, confirm. The Blendling appears. "Same fee, and this
time somebody is in this room, painted like it. For my eyes only." Look around slowly, let the viewer search too,
then find the crouching Blendling on the floorboards. "There." Put the crosshair on it and click: the ball splats, it
lights up with its name. (Optional: waste one ball on a lamp first: "That was a lamp.")

Optionally open the map (M), switch to the *Scan* tab and scan two areas: "If the house is too big, the contract counts who hides in which room
without seeing anyone, and only I can read the answer."

Press Done. While it settles (the clock on the pill keeps running): "My shots go to the contract encrypted. It tests
every ball against every hider's encrypted position, then decrypts exactly one thing, which hiders got hit, with a
proof it checks onchain. What I saw on screen was a preview; this is the referee."

Result card: "Caught. Now, and only now, where it stood, its paint and its pose are public." Point out a rustle if
there is one: "This ball landed in the same 8-metre square as someone I never spotted. Only I know that."

> Seek를 누르면 그냥 집에 들어가(이때는 돈도 지갑 확인도 없음, 집은 비어 보여). 조준점으로 방을 가리키고 **E**(또는 노란 "Look in the …"
> 버튼)를 누르면 지갑 확인 1번(보기 값 15씨앗)과 서명 1번(처음 한 번)이 떠. 빈 방이면 "Nobody is hiding in the …"만
> 나오고, 지갑 A가 숨은 구역을 가리키고 누르면 캐릭터가 칠한 모습 그대로 나타나. 미리 지갑 A가 어느 구역에 숨었는지 알아 두면
> 촬영이 쉬워. 조준점을 몸에 올리고 클릭하면 바로 맞은 표시와 이름표가 떠. Done을 누르면 지갑 확인 2번
> (발사, 정산)이 더 뜨고 30~60초 걸리니 그 사이에 위 문장을 말하면 시간이 맞아.

**2:10 – 2:40 · Why FHE**

"A game server would know where everyone is, and decide who else gets to know. Here the room lives onchain as
ciphertext, and the contract itself sells sight, one room at a time: the fee goes straight to the hiders, one seeker
gets to decrypt who stands in the room they asked for, and everyone else, the deployer included, sees an empty house. The camouflage score, the catch test,
the scan counts: all computed on ciphertext. A hider who slips away was only ever seen by seekers who paid them."

**2:40 – 3:00 · Close**

"Blendlings. Walk in, paint yourself, vanish, or go find the ones who did. Practice with bots and no wallet on a map four times bigger, or play
live on Sepolia. Links below."

> 마지막에 연습 모드의 큰 맵(이웃집, 수영장, 길, 지하도, 공원)을 몇 초 보여주면 좋아.
