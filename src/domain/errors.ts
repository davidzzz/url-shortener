export class DuplicateCodeError extends Error {
  constructor(code: string) {
    super(`Duplicate code: ${code}`);
    this.name = "DuplicateCodeError";
  }
}

export class StorageUnavailableError extends Error {
  constructor() {
    super("Storage unavailable");
    this.name = "StorageUnavailableError";
  }
}

export class StorageCorruptionError extends Error {
  constructor() {
    super("Stored record is corrupted");
    this.name = "StorageCorruptionError";
  }
}
