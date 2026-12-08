import type { UserRole } from "../generated/prisma/enums.js";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        sessionId: string;
        user: {
          id: string;
          username: string;
          email: string;
          displayName: string;
          isDeveloper: boolean;
          role: UserRole;
        };
      };
    }
  }
}

export {};
