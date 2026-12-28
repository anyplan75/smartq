# SmartQ 클라이언트 SDK

허브(`ws://<IP>:8080/ws`)에 붙는 파트 앱용 공통 모듈입니다.

## TypeScript — `show-client.ts`

```ts
import { ShowClient } from './show-client';

const client = new ShowClient({ hubHost: '192.168.0.10', role: 'LIGHTING' });
client.onStandby = (cue, sec) => { /* 예고 */ };
client.onGo = (cue, meta) => {
  // meta.errorMs = 실행 오차(ms). 0.01초 = 10ms
};
client.onPanic = (reason) => { /* 안전 상태 */ };
client.onRestoreState = (state, targetCueId) => { /* 리허설 점프 복원 */ };
client.connect();
```

Node에서 검증할 때는 `ws` 패키지를 넘깁니다.

```ts
import WebSocket from 'ws';
new ShowClient({ hubHost: '127.0.0.1', role: 'AUDIO', WebSocketImpl: WebSocket as unknown as typeof WebSocket });
```

자동 처리: REGISTER, HEARTBEAT(2초), TIME_SYNC, 끊김 시 1초 재연결, GO/PANIC 즉시 ACK.

`clockOffsetMs`는 신호가 오가는 시간을 뺀 값입니다. 연결 직후 0.06초 간격으로 8번, 그 뒤 1초마다 재고, 최근 40초 가운데 가장 빨리 오간 답을 씁니다.

## 스마트 스코어의 박에 맞추기: `client.song`

스코어가 허브에 연결되어 있으면 곡의 박 표와 재생 상태가 저절로 들어옵니다. 스코어가 없으면 아무 일도 하지 않습니다. 계산은 `song-sync.ts`에 있고, 이 파일은 `shared/protocol.ts`의 타입만 쓰므로 다른 제품에 그대로 옮길 수 있습니다.

```ts
const beats = client.song.follower.map?.beats.map((beat) => beat.timeSec) ?? [];

// 정박, 장비 지연 80ms. 곡의 각 위치가 울리기 80ms 전에 부릅니다.
const stop = client.song.schedule(beats, { leadBeats: 0, delayMs: 80 }, ({ targetSec }) => {
  /* targetSec에 맞춘 명령 */
});

client.song.position(); // 지금 울리는 곡의 위치(초). 소식이 없으면 null
client.song.beat();     // 지금 박의 순서(0부터, 박 사이는 소수)
client.song.lost;       // 6초 넘게 소식이 없으면 true. 예약은 곡 끝까지 이어집니다
client.song.clear();    // 운영자가 손으로 멈출 때
```

`client.song.onNews`는 소식이 올 때마다 불립니다.

| 값 | 뜻 | 할 일 |
| --- | --- | --- |
| `map` | 새 박 표. 곡이 바뀌었거나 박자를 고침 | 표로 정한 예약이면 다시 `schedule` |
| `moved` | 재생, 멈춤, 이동, 곡 변경 | 새 위치의 모습으로 바로 바꾸기 |
| `state` | 하던 재생이 그대로 이어짐 | 없음 |
| `lost` | 6초 동안 소식이 없음 | "스코어 끊김" 표시 |

- 멈추면 예약도 멈추고, 다시 재생하면 이어집니다. 이동하면서 건너뛴 위치는 부르지 않습니다.
- 반복 구간에서는 바퀴마다 다시 부릅니다. `leadBeats`로 먼저 움직일 일은 앞 바퀴의 끝에서 부릅니다.
- `clear()` 뒤에도 스코어가 새 표와 상태를 보내면 다시 따라갑니다.

## Swift — `ShowClient.swift`

순수 Swift + `URLSessionWebSocketTask`. Xcode 프로젝트에 파일만 추가하면 됩니다.

```swift
let client = ShowClient(hubHost: "192.168.0.10", role: .lighting)
client.onGo = { cue, meta in /* ... */ }
client.connect()

// 스코어의 박에 맞추기. 뜻은 위의 TypeScript와 같습니다.
client.song.onNews = { news in
    guard news == .map, let map = client.song.follower.map else { return }
    stop?()
    stop = client.song.schedule(map.beats.map(\.timeSec), timing: SongTiming(delayMs: 80)) { fire in /* ... */ }
}
```

## 역할(role)

`LIGHTING` | `INTERCOM` | `AUDIO` | `VIDEO`

스마트 스코어는 `SCORE`로 등록합니다. 박자를 보내는 쪽이므로 SDK의 역할에는 없습니다.
