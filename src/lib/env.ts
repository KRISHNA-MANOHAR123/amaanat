import { validateEncryptionConfig } from './encryption.ts';

export interface EnvValidationResult {
  ok: boolean;
  isProduction: boolean;
  errors: string[];
  warnings: string[];
}

export function validateEnvironment(env: NodeJS.ProcessEnv = process.env): EnvValidationResult {
  const isProduction = env['NODE_ENV'] === 'production';
  const errors: string[] = [];
  const warnings: string[] = [];

  const encCheck = validateEncryptionConfig(env);
  if (!encCheck.ok && encCheck.reason) {
    errors.push(encCheck.reason);
  } else if (encCheck.mode === 'dev-ephemeral') {
    warnings.push('DATA_ENCRYPTION_KEY unset (using ephemeral dev key).');
  } else if (encCheck.mode === 'dev-derived' && encCheck.reason) {
    warnings.push(encCheck.reason);
  }

  const hasDatabaseUrl = Boolean(env['DATABASE_URL']?.trim());
  const hasSplitDb =
    Boolean(env['SQL_HOST']?.trim()) &&
    Boolean(env['SQL_USER']?.trim()) &&
    Boolean(env['SQL_DB_NAME']?.trim());

  if (!hasDatabaseUrl && !hasSplitDb) {
    if (isProduction) {
      errors.push('Database configuration missing: set DATABASE_URL or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME.');
    } else {
      warnings.push('Database connection environment variables are not fully set.');
    }
  }

  const appUrl = env['APP_URL']?.trim() ?? '';
  if (isProduction) {
    if (!appUrl) {
      errors.push('APP_URL is required in production for strict CORS and CSRF checks.');
    } else {
      try {
        const parsed = new URL(appUrl);
        if (parsed.protocol !== 'https:') {
          warnings.push('APP_URL should use https:// in production.');
        }
      } catch {
        errors.push('APP_URL is not a valid URL.');
      }
    }
  }

  const rawRateLimitUrl = env['RATE_LIMIT_STORE_URL']?.trim() ?? '';
  const hasRateLimitStoreUrl = rawRateLimitUrl.length > 0 && rawRateLimitUrl !== '""' && rawRateLimitUrl !== "''";
  if (isProduction && !hasRateLimitStoreUrl) {
    warnings.push(
      'RATE_LIMIT_STORE_URL empty; using in-memory rate limiter (single-instance).'
    );
  }

  return {
    ok: errors.length === 0,
    isProduction,
    errors,
    warnings,
  };
}

