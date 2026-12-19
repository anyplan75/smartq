import type { DeviceView } from '../types';

const TABS: { id: DeviceView; label: string }[] = [
  { id: 'mac', label: '맥 메인 관제' },
  { id: 'ipad', label: '아이패드 현장 제어' },
  { id: 'stage', label: '사회자·무대용 타이머' },
];

interface Props {
  view: DeviceView;
  onChange: (v: DeviceView) => void;
}

export function DeviceTabs({ view, onChange }: Props) {
  return (
    <nav className="device-tabs" aria-label="장치 화면 전환">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className={view === t.id ? 'device-tab active' : 'device-tab'}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}
