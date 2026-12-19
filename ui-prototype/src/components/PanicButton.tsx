import { useEffect, useRef, useState } from 'react';

interface Props {
  onPanic: () => void;
  disabled?: boolean;
  className?: string;
  label?: string;
}

/** 0.8초 길게 누르기 또는 짧은 두 번으로 PANIC */
export function PanicButton({
  onPanic,
  disabled,
  className = '',
  label = 'PANIC',
}: Props) {
  const [armed, setArmed] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef(0);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  const clearHold = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const startHold = () => {
    if (disabled) return;
    holdStart.current = Date.now();
    clearHold();
    holdTimer.current = setTimeout(() => {
      onPanic();
      setArmed(false);
    }, 800);
  };

  const endHold = () => {
    const held = Date.now() - holdStart.current;
    clearHold();
    if (held < 800) {
      if (armed) {
        onPanic();
        setArmed(false);
      } else {
        setArmed(true);
      }
    }
  };

  return (
    <button
      type="button"
      className={`panic-btn ${armed ? 'armed' : ''} ${className}`}
      disabled={disabled}
      onPointerDown={startHold}
      onPointerUp={endHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
    >
      {armed ? '한 번 더 / 길게' : label}
    </button>
  );
}
