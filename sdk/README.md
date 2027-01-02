# SmartQ 클라이언트 SDK

허브(`ws://<IP>:43600/ws`)에 붙는 파트 앱용 공통 모듈입니다.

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

자동 처리: REGISTER, HEARTBEAT(2초), TIME_SYNC(`clockOffset`), 끊김 시 1초 재연결, GO/PANIC 즉시 ACK.

## Swift — `ShowClient.swift`

순수 Swift + `URLSessionWebSocketTask`. Xcode 프로젝트에 파일만 추가하면 됩니다.

```swift
let client = ShowClient(hubHost: "192.168.0.10", role: .lighting)
client.onGo = { cue, meta in /* ... */ }
client.connect()
```

## 역할(role)

`LIGHTING` | `INTERCOM` | `AUDIO` | `VIDEO`
