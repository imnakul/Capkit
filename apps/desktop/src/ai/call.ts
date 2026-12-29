/** One request of an AI app while it runs. */
export type AiCall = {
  readonly request: string;
  readonly client: string;
  /** Ends when the AI app gives up, or when AI control is turned off. */
  readonly signal: AbortSignal;
  readonly progress: (fraction: number, message: string) => void;
};
