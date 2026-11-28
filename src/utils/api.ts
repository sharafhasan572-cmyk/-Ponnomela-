let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'Ponnomela-Web',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (memoryAuthToken) {
    headers['Authorization'] = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatBDT(amount: number): string {
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

export function sanitizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

export const DEFAULT_WHATSAPP_1 = '8801923191973';
export const DEFAULT_WHATSAPP_2 = '8801921379332';

export interface WhatsAppContactOption {
  id: 1 | 2;
  labelBn: string;
  labelEn: string;
  digits: string;
  display: string;
}

export function formatWhatsAppDisplay(digits: string): string {
  const clean = sanitizeWhatsAppNumber(digits);
  if (!clean) return '';
  return `+${clean}`;
}

export function getWhatsAppOptions(settings?: {
  whatsapp_number?: string;
  whatsapp_number_2?: string;
}): WhatsAppContactOption[] {
  const primaryDigits = sanitizeWhatsAppNumber(settings?.whatsapp_number || '') || DEFAULT_WHATSAPP_1;
  const secondaryDigits = sanitizeWhatsAppNumber(settings?.whatsapp_number_2 || '') || DEFAULT_WHATSAPP_2;

  const list: WhatsAppContactOption[] = [
    {
      id: 1,
      labelBn: 'WhatsApp অর্ডার ১',
      labelEn: 'WhatsApp Order 1',
      digits: primaryDigits,
      display: formatWhatsAppDisplay(primaryDigits),
    },
  ];

  if (secondaryDigits && secondaryDigits !== primaryDigits) {
    list.push({
      id: 2,
      labelBn: 'WhatsApp অর্ডার ২',
      labelEn: 'WhatsApp Order 2',
      digits: secondaryDigits,
      display: formatWhatsAppDisplay(secondaryDigits),
    });
  }

  return list;
}

export function buildWhatsAppUrl(digits: string, message: string): string {
  const clean = sanitizeWhatsAppNumber(digits);
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}

