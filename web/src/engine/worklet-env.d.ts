/** The slice of AudioWorkletGlobalScope the processor uses; TypeScript's DOM lib does not declare it. */
declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void
