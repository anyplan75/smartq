import { useEffect, useState } from 'react';
import { ControllerPage } from './pages/ControllerPage';
import { OutputDisplayPage } from './pages/OutputDisplayPage';
import { SimulatorPage } from './pages/SimulatorPage';
import { StageDisplayPage } from './pages/StageDisplayPage';

type Route = 'controller' | 'stage' | 'output' | 'sim';

function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  if (h.startsWith('stage')) return 'stage';
  if (h.startsWith('output')) return 'output';
  if (h.startsWith('sim')) return 'sim';
  return 'controller';
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromHash);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (route === 'stage') return <StageDisplayPage />;
  if (route === 'output') return <OutputDisplayPage />;
  if (route === 'sim') return <SimulatorPage />;
  return <ControllerPage />;
}
