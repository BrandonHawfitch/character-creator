/** Pieces the server's checks of what it is sent are made of. */
import { z } from 'zod';

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const words = (max: number) => z.string().trim().max(max);
