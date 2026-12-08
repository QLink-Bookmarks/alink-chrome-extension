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
        models: { id: number; model: string }[];
      }[];
      providerId: number | null;
    }
  | { status: 'signed-out' | 'error' };
