import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('appointflow_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const url = error.config?.url || '';
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        localStorage.removeItem('appointflow_token');
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  },
);

export type Role = 'CUSTOMER' | 'PROVIDER' | 'ADMIN';
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  timezone: string;
  avatarUrl?: string | null;
  providerProfile?: ProviderProfile | null;
}

export interface Service {
  id: string;
  providerId: string;
  name: string;
  description: string;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  isActive: boolean;
}

export interface ProviderProfile {
  id: string;
  userId: string;
  businessName: string;
  category: string;
  bio: string;
  location: string;
  photoUrl?: string | null;
  isApproved: boolean;
  minNoticeHours: number;
  maxAdvanceDays: number;
  cancellationCutoffHours: number;
  user?: { name: string; timezone: string; email?: string };
  services?: Service[];
}

export interface GeneratedSlot {
  startTimeUtc: string;
  endTimeUtc: string;
  bufferEndTimeUtc: string;
  customerLocalDate: string;
  customerStartTime: string;
  customerEndTime: string;
  available: boolean;
  reason?: string;
}

export interface Booking {
  id: string;
  providerId: string;
  serviceId: string;
  customerId: string;
  startTime: string;
  endTime: string;
  bufferEndTime: string;
  status: BookingStatus;
  notes?: string | null;
  totalPrice: number;
  createdAt: string;
  provider: ProviderProfile & { user?: { name: string; timezone: string; email?: string } };
  service: Service;
  customer?: { id: string; name: string; email: string; timezone: string };
}

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(err)) {
    return (err.response?.data as { error?: string })?.error || err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}
