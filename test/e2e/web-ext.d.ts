// The part of web-ext's programmatic interface the tests use; the package
// ships no type definitions.
declare module 'web-ext' {
  interface RunOptions {
    sourceDir: string;
    target: string[];
    firefox?: string;
    args?: string[];
    noInput?: boolean;
    noReload?: boolean;
  }
  interface Runner {
    exit(): Promise<void>;
  }
  const webExt: {
    cmd: {
      run(options: RunOptions, config?: { shouldExitProgram: boolean }): Promise<Runner>;
    };
  };
  export default webExt;
}
