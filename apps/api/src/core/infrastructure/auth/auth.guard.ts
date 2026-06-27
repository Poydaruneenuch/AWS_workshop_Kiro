/**
 * AuthGuard (core/infrastructure/auth).
 *
 * Validates the internal session JWT presented as `Authorization: Bearer
 * <token>`, then attaches the resulting {@link SessionUser} ({ sub, role }) to
 * the request so {@link RolesGuard} and `@CurrentUser()` can read it.
 *
 * Throws {@link UnauthorizedError} (→ HTTP 401 via the GlobalExceptionFilter)
 * when the token is absent, malformed, or fails verification.
 */
import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";

import { UnauthorizedError } from "../../domain";
import { JWT_SERVICE } from "./auth.tokens";
import type { JwtService } from "./jwt.service";
import {
  REQUEST_USER_PROPERTY,
  extractBearerToken,
  type AuthenticatedRequest,
} from "./session-user";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(JWT_SERVICE) private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request);
    if (token === undefined) {
      throw new UnauthorizedError("Missing bearer token");
    }
    const user = await this.jwtService.verify(token);
    request[REQUEST_USER_PROPERTY] = user;
    return true;
  }
}
