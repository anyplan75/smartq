import { DeviceTabs } from './components/DeviceTabs';
import { PrototypeProvider, useProto } from './state';
import { IPadFieldView } from './views/IPadFieldView';
import { MacMainView } from './views/MacMainView';
import { StageTimerView } from './views/StageTimerView';

function Shell() {
  const { view, setView } = useProto();

  return (
    <div className="proto-root">
      <div className="proto-top">
        <div className="proto-badge">
          <span className="brand">SmartQ</span>
          <span className="proto-sub">중앙 관제 프로토타입 · 샘플 데이터</span>
        </div>
        <DeviceTabs view={view} onChange={setView} />
      </div>
      <div className="proto-viewport">
        {view === 'mac' && <MacMainView />}
        {view === 'ipad' && <IPadFieldView />}
        {view === 'stage' && <StageTimerView />}
      </div>
    </div>
  );
}

export function App() {
  return (
    <PrototypeProvider>
      <Shell />
    </PrototypeProvider>
  );
}
