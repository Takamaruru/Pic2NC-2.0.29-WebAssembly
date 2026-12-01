// TypeScript bindings for emscripten-generated code.  Automatically generated at compile time.
interface WasmModule {
}

type EmbindString = ArrayBuffer|Uint8Array|Uint8ClampedArray|Int8Array|string;
export interface ClassHandle {
  isAliasOf(other: ClassHandle): boolean;
  delete(): void;
  deleteLater(): this;
  isDeleted(): boolean;
  clone(): this;
}
export interface ImageProcessing extends ClassHandle {
  process(): void;
  clearRoi(): void;
  empty(): boolean;
  setMedianKsize(_0: number): void;
  setMorphologyOpen(_0: number): void;
  setMorphologyClose(_0: number): void;
  setRoi(_0: number, _1: number, _2: number, _3: number): void;
  getOriginalImage(): any;
  getNoiseRemovedImage(): any;
  getOutputImage(): any;
}

export interface NcData extends ClassHandle {
  getBlockCount(): number;
  getImageWidth(): number;
  getImageHeight(): number;
  getG0Length(): number;
  getG1Length(): number;
  getOutputString(): string;
  generate(_0: any): void;
  getToolPath(): any;
}

export type NcParams = {
  fileType: EmbindString,
  workWidth: number,
  workHeight: number,
  retractHeight: number,
  cuttingDepth: number,
  spindleSpeed: number,
  feedRate: number,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  numOfIgnore: number,
  tolerance: number,
  enablePocketMilling: boolean,
  enableCutterCompensation: boolean,
  cutterR: number,
  pickfeed: number,
  stlHeight: number
};

interface EmbindModule {
  ImageProcessing: {
    new(_0: any, _1: number, _2: number, _3: number, _4: number, _5: number): ImageProcessing;
  };
  NcData: {
    new(_0: ImageProcessing, _1: NcParams): NcData;
  };
}

export type MainModule = WasmModule & EmbindModule;
export default function MainModuleFactory (options?: unknown): Promise<MainModule>;
