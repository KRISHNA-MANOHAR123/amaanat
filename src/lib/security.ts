/**
 * Amaanat Client & Shared Heuristic Security Guardrails
 * Heuristic input filter and browser file pre-screening (NOT an enterprise WAF or antivirus engine):
 * - Magic-byte vs extension verification (blocks spoofed executables)
 * - Active-script pattern checks for PDFs, SVGs, HTML, and XML
 * - Shannon entropy indicator (flags unusually packed/encrypted binaries)
 * - Strict MIME-type allowlist check and safe filename normalization
 * - Narrow heuristic pattern rules (XSS, SQLi, Path Traversal, Command Injection, Cloud Metadata SSRF, XXE)
 */

export interface WafRuleResult {
  ruleId: string;
  category: string;
  matched: string;
  action: 'BLOCKED' | 'ALLOWED';
  description: string;
}

export interface WafScanSummary {
  input: string;
  safe: boolean;
  triggeredRules: WafRuleResult[];
  sanitizedPreview: string;
  checkedAt: number;
}

const WAF_RULES: Array<{
  id: string;
  category: string;
  pattern: RegExp;
  description: string;
}> = [
  {
    id: 'WAF-XSS-01',
    category: 'Script Injection',
    // Matches <script>, inline event handlers, or executable javascript: URIs (without false-blocking prose like "JavaScript: notes")
    pattern: /<\s*script\b|\bjavascript\s*:\s*(?:alert|prompt|confirm|eval|void|document|window|location|fetch|Function|String|fromCharCode|[\w$.]+\s*\()|\bon(?:error|load|click|mouseover|focus)\s*=/i,
    description: 'Blocks executable script tags, inline event handlers, and executable javascript: URIs.',
  },
  {
    id: 'WAF-SQLI-01',
    category: 'Query Injection',
    pattern: /('|")\s*(or|and)\s+('?\d+'?\s*=\s*'?\d+'?|true\b)|\bunion\s+(?:all\s+)?select\b(?:\s+(?:distinct\s+)?(?:\*|null\b|\d+|@@\w+|['"`]|(?:char|concat|group_concat|version|database|user|current_user)\s*\(|[\w.`"]+\s*(?:,|\bfrom\b)))|;\s*drop\s+table\b/i,
    description: 'Blocks tautology, UNION extraction, and destructive SQL fragments.',
  },
  {
    id: 'WAF-PATH-01',
    category: 'Path Traversal',
    pattern: /\.\.[/\\]|%2e%2e[/\\]|\/etc\/passwd|c:\\windows/i,
    description: 'Blocks directory-escaping sequences targeting host filesystem files.',
  },
  {
    id: 'WAF-CMD-01',
    category: 'Command Injection',
    pattern: /(;|\||&&)\s*(rm\s+-rf|curl\s+|wget\s+|nc\s+|bash\s+-i|powershell\b)/i,
    description: 'Blocks chained shell invocation attempts in text or parameter payloads.',
  },
  {
    id: 'WAF-SSRF-01',
    category: 'Cloud Metadata Probe',
    // Narrowed to cloud instance metadata endpoints so ordinary text mentioning localhost or LAN IPs is not false-blocked
    pattern: /https?:\/\/(169\.254\.169\.254|metadata\.google\.internal|100\.100\.100\.200)/i,
    description: 'Blocks cloud instance metadata URLs from reaching server-side handlers.',
  },
  {
    id: 'WAF-XXE-01',
    category: 'XML Entity Injection',
    pattern: /<!\s*(DOCTYPE|ENTITY)\b[^>]*(\bSYSTEM\b|\bPUBLIC\b|file:\/\/|expect:\/\/|php:\/\/)/i,
    description: 'Blocks XML external entity declarations and dangerous DTD references.',
  },
];

export function evaluateWafPayload(rawInput: string): WafScanSummary {
  const triggeredRules: WafRuleResult[] = [];
  for (const rule of WAF_RULES) {
    const match = rawInput.match(rule.pattern);
    if (match) {
      triggeredRules.push({
        ruleId: rule.id,
        category: rule.category,
        matched: match[0],
        action: 'BLOCKED',
        description: rule.description,
      });
    }
  }

  const sanitizedPreview = rawInput
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

  return {
    input: rawInput,
    safe: triggeredRules.length === 0,
    triggeredRules,
    sanitizedPreview,
    checkedAt: Date.now(),
  };
}

export interface FileSecurityReport {
  fileName: string;
  sizeBytes: number;
  declaredExt: string;
  detectedSignature: string;
  entropy: number;
  riskLevel: 'clean' | 'warning' | 'blocked';
  findings: string[];
  allowedToSeal: boolean;
}

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'dll', 'bat', 'cmd', 'ps1', 'sh', 'scr', 'vbs', 'jar', 'msi', 'apk', 'com',
  'php', 'phtml', 'jsp', 'asp', 'aspx', 'cgi', 'pl', 'py', 'rb', 'js', 'mjs', 'hta',
]);

function computeShannonEntropy(bytes: Uint8Array): number {
  if (bytes.length === 0) return 0;
  const sampleSize = Math.min(bytes.length, 65536);
  const counts = new Uint32Array(256);
  for (let i = 0; i < sampleSize; i++) {
    counts[bytes[i]]++;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] === 0) continue;
    const p = counts[i] / sampleSize;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 100) / 100;
}

function detectMagicSignature(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return 'PE/DOS Executable (MZ)';
  }
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return 'Linux Executable (ELF)';
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && bytes[3] === 0xcf))
  ) {
    return 'macOS Executable (Mach-O)';
  }
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) {
    return 'Shell Script Executable (#!)';
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'PDF Document';
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'PNG Image';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'JPEG Image';
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'WebM / MKV Video';
  }
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'MP4 / MOV Video';
  }
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'ZIP / Office Archive';
  }
  return 'Plain / Custom Binary';
}

export function scanBytesForMalware(fileName: string, bytes: Uint8Array): FileSecurityReport {
  const safeName = fileName.replace(/\0/g, '').trim();
  const hasTraversal = /(\.\.[/\\]|[/\\]|%2e%2e|%00)/i.test(fileName);
  const parts = safeName.toLowerCase().split('.').filter(Boolean);
  const declaredExt = parts.length > 1 ? parts[parts.length - 1] : 'none';
  const allExtensions = parts.length > 1 ? parts.slice(1) : [];
  const detectedSignature = detectMagicSignature(bytes);
  const entropy = computeShannonEntropy(bytes);
  const findings: string[] = [];
  let riskLevel: 'clean' | 'warning' | 'blocked' = 'clean';

  if (hasTraversal || fileName.includes('\0')) {
    findings.push('Filename contains path traversal or null-byte characters.');
    riskLevel = 'blocked';
  }

  if (BLOCKED_EXTENSIONS.has(declaredExt)) {
    findings.push(`Blocked executable extension (.${declaredExt}) is not permitted.`);
    riskLevel = 'blocked';
  } else if (allExtensions.some((ext) => BLOCKED_EXTENSIONS.has(ext))) {
    findings.push('Blocked double-extension executable filename detected.');
    riskLevel = 'blocked';
  }

  if (detectedSignature.includes('Executable')) {
    findings.push(`Binary header matches ${detectedSignature}; rejected even if renamed.`);
    riskLevel = 'blocked';
  }

  // Scan initial text window for embedded script / active PDF triggers / XXE declarations
  const textSlice = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(0, Math.min(bytes.length, 65536))
  );

  if (detectedSignature === 'PDF Document' && /\/(JavaScript|JS|Launch|OpenAction|EmbeddedFiles)\b/i.test(textSlice)) {
    findings.push('PDF contains active script or auto-launch directives.');
    riskLevel = 'blocked';
  }

  if (
    (declaredExt === 'svg' || declaredExt === 'html' || declaredExt === 'htm' || declaredExt === 'xml') &&
    /<\s*script\b|on(load|error)\s*=|javascript\s*:|<!\s*(DOCTYPE|ENTITY)\b/i.test(textSlice)
  ) {
    findings.push('Markup file contains active script or external XML entity declaration.');
    riskLevel = 'blocked';
  } else if (/<!\s*ENTITY\b[^>]*(\bSYSTEM\b|\bPUBLIC\b)/i.test(textSlice)) {
    findings.push('File contains external XML entity declaration.');
    riskLevel = 'blocked';
  }

  if (
    entropy > 7.85 &&
    bytes.length > 1024 &&
    !detectedSignature.includes('PNG') &&
    !detectedSignature.includes('JPEG') &&
    !detectedSignature.includes('ZIP') &&
    !detectedSignature.includes('Video')
  ) {
    findings.push(`High byte entropy (${entropy} / 8.0) resembles packed or encrypted content.`);
    if (riskLevel === 'clean') riskLevel = 'warning';
  }

  if (findings.length === 0) {
    findings.push('Header signature clean, no embedded active scripts detected, normal entropy.');
  }

  return {
    fileName: safeName,
    sizeBytes: bytes.length,
    declaredExt,
    detectedSignature,
    entropy,
    riskLevel,
    findings,
    allowedToSeal: riskLevel !== 'blocked',
  };
}

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'audio/webm',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/octet-stream',
]);

export function sanitizeUploadFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? 'upload.bin';
  const cleaned = base
    .replace(/\0/g, '')
    .replace(/[^a-zA-Z0-9._\-\s()]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim()
    .slice(0, 140);
  return cleaned || 'upload.bin';
}

export function validateDeclaredMimeType(declaredMime: string | undefined, detectedSignature: string): {
  ok: boolean;
  reason?: string;
} {
  if (!declaredMime) return { ok: true };
  const normalized = declaredMime.split(';')[0].trim().toLowerCase();
  if (!normalized) return { ok: true };
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(normalized)) {
    return { ok: false, reason: `MIME type "${normalized}" is not allowed.` };
  }
  if (normalized === 'application/pdf' && detectedSignature !== 'PDF Document') {
    return { ok: false, reason: 'Declared PDF MIME type does not match file signature.' };
  }
  if (normalized === 'image/png' && detectedSignature !== 'PNG Image') {
    return { ok: false, reason: 'Declared PNG MIME type does not match file signature.' };
  }
  if (normalized === 'image/jpeg' && detectedSignature !== 'JPEG Image') {
    return { ok: false, reason: 'Declared JPEG MIME type does not match file signature.' };
  }
  return { ok: true };
}

export async function scanFileForMalware(file: File): Promise<FileSecurityReport> {
  const buf = await file.arrayBuffer();
  return scanBytesForMalware(file.name, new Uint8Array(buf));
}

