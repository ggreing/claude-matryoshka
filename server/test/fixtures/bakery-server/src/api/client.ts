import type { Booking, Bread, NewBooking } from './contract';
import { api } from './http';

/** One function per endpoint of the plan. Only the Worker edits this file. */
export const listBreads = () => api<Bread[]>('GET', '/api/breads');
export const listBookings = () => api<Booking[]>('GET', '/api/bookings');
export const createBooking = (input: NewBooking) => api<Booking>('POST', '/api/bookings', input);
export const cancelBooking = (id: number) => api<{ ok: true }>('DELETE', `/api/bookings/${id}`);
