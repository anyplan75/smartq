/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SMARTQ_HUB_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  smartq?: {
    platform: string;
    versions: {
      electron?: string;
      chrome?: string;
      node?: string;
    };
  };
}
