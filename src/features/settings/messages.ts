export interface AiDefaultSelection {
  providerId: number;
  modelId: number;
}

export type AiDefaultResult =
  | {
      status: 'ok';
      providers: {
        providerId: number;
        providerType: string;
        label: string;
        modelId: number;
      }[];
      catalog: {
        providerId: number;
        label: string;
        modelNames: string[];
      }[];
      providerId: number | null;
    }
  | { status: 'signed-out' | 'error' };
