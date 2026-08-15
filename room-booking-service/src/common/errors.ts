export abstract class DomainError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  readonly status = 400;
  readonly code = 'ValidationError';
}

export class NotFoundError extends DomainError {
  readonly status = 404;
  readonly code = 'NotFoundError';
}

export class ConflictError extends DomainError {
  readonly status = 409;
  readonly code = 'ConflictError';
}

const UNIQUE_VIOLATION = '23505';
const EXCLUSION_VIOLATION = '23P01';

function propertyOf(error: unknown, key: string): string | undefined {
  if (typeof error === 'object' && error !== null && key in error) {
    const value = (error as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : undefined;
  }
  return undefined;
}

export function isUniqueViolation(
  error: unknown,
  constraint?: string,
): boolean {
  return (
    propertyOf(error, 'code') === UNIQUE_VIOLATION &&
    (constraint === undefined || propertyOf(error, 'constraint') === constraint)
  );
}

export function isExclusionViolation(error: unknown): boolean {
  return propertyOf(error, 'code') === EXCLUSION_VIOLATION;
}
