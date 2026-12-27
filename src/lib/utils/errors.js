export class AppError extends Error {
  constructor(code, message, statusCode = 500, publicMessage = null) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.publicMessage = publicMessage || message;
  }
}

export function isAppError(error) {
  return error instanceof AppError || (error && typeof error.code === 'string' && typeof error.statusCode === 'number');
}

export function toPublicError(error, fallbackMessage = 'خطای داخلی سرور رخ داد.') {
  if (isAppError(error)) {
    return {
      statusCode: error.statusCode,
      body: {
        error: error.code,
        message: error.publicMessage,
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      error: 'INTERNAL_ERROR',
      message: fallbackMessage,
    },
  };
}
