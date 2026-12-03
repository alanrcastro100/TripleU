export class SchemaValidationError extends Error {
  readonly jsonPath: string;

  constructor(jsonPath: string, message: string) {
    super(`Schema validation failed at ${jsonPath}: ${message}`);
    this.name = "SchemaValidationError";
    this.jsonPath = jsonPath;
  }
}

export class MissingAssetError extends Error {
  readonly assetId: string;

  constructor(assetId: string, context?: string) {
    super(
      context
        ? `Missing asset "${assetId}" (${context})`
        : `Missing asset "${assetId}"`,
    );
    this.name = "MissingAssetError";
    this.assetId = assetId;
  }
}

export class CyclicSceneInstanceError extends Error {
  readonly cycle: readonly string[];

  constructor(cycle: readonly string[]) {
    super(`Cyclic SceneInstance detected: ${cycle.join(" -> ")}`);
    this.name = "CyclicSceneInstanceError";
    this.cycle = Object.freeze([...cycle]);
  }
}
