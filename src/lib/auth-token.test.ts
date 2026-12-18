import { describe, expect, it } from 'vitest';
import {
  createAccessToken,
  createRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  type AuthUserPayload,
} from './auth-token';

const user: AuthUserPayload = {
  userId: 'user-1',
  sessionId: 'session-1',
  username: 'tester',
  role: 'USER',
  nickname: 'Tester',
};

describe('session-bound auth tokens', () => {
  it('embeds the session id in access and refresh tokens', async () => {
    const [accessToken, refreshToken] = await Promise.all([
      createAccessToken(user),
      createRefreshToken(user),
    ]);

    await expect(verifyAccessToken(accessToken)).resolves.toMatchObject({
      valid: true,
      payload: { ...user, type: 'access' },
    });
    await expect(verifyRefreshToken(refreshToken)).resolves.toMatchObject({
      valid: true,
      payload: { ...user, type: 'refresh' },
    });
  });

  it('rejects tokens verified as the wrong type', async () => {
    const refreshToken = await createRefreshToken(user);

    await expect(verifyAccessToken(refreshToken)).resolves.toMatchObject({
      valid: false,
      payload: null,
    });
  });

  it('rejects a signed legacy token that has no session id', async () => {
    const legacyUser = { ...user } as Partial<AuthUserPayload>;
    delete legacyUser.sessionId;
    const legacyToken = await createAccessToken(legacyUser as AuthUserPayload);

    await expect(verifyAccessToken(legacyToken)).resolves.toMatchObject({
      valid: false,
      payload: null,
    });
  });
});
