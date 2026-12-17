/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SMARTQ_HUB_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface SmartqDisplay {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
}

interface Window {
  smartq?: {
    platform: string;
    versions: {
      electron?: string;
      chrome?: string;
      node?: string;
    };
    listDisplays?: () => Promise<SmartqDisplay[]>;
    openOutputWindow?: (displayId: number) => Promise<void>;
    getAudioSinks?: () => Promise<Array<{ deviceId: string; label: string }>>;
  };
}
