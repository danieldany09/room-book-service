import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

import { DomainError } from './errors';

export interface ErrorResponse {
  error: string;
  message: string;
}

const STATUS_TO_CODE: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'ValidationError',
  [HttpStatus.NOT_FOUND]: 'NotFoundError',
  [HttpStatus.CONFLICT]: 'ConflictError',
};

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.normalise(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled exception: ${String(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(status).json(body);
  }

  private normalise(exception: unknown): {
    status: number;
    body: ErrorResponse;
  } {
    if (exception instanceof DomainError) {
      return {
        status: exception.status,
        body: { error: exception.code, message: exception.message },
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return {
        status,
        body: {
          error: STATUS_TO_CODE[status] ?? 'HttpError',
          message: messageOf(exception),
        },
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        error: 'InternalServerError',
        message: 'An unexpected error occurred.',
      },
    };
  }
}

function messageOf(exception: HttpException): string {
  const payload = exception.getResponse();

  if (typeof payload === 'string') {
    return payload;
  }

  const { message } = payload as { message?: unknown };

  if (Array.isArray(message)) {
    return message.map(String).join('; ');
  }

  return typeof message === 'string' ? message : exception.message;
}
