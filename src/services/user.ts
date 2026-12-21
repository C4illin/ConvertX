import { randomUUID } from "node:crypto";

import { jwt } from "@elysia/jwt";
import { Elysia, t } from "elysia";

import { WEBROOT } from "../helpers/env";
import { isHtmlPageRequest } from "../helpers/isHtmlPageRequest";

export const userService = new Elysia({ name: "user/service" })
  .use(
    jwt({
      name: "jwt",
      schema: t.Object({
        id: t.String(),
      }),
      secret: process.env.JWT_SECRET ?? randomUUID(),
      exp: "7d",
    }),
  )
  .model({
    signIn: t.Object({
      email: t.String(),
      password: t.String(),
    }),
    session: t.Cookie({
      auth: t.String(),
      jobId: t.Optional(t.String()),
    }),
    optionalSession: t.Cookie({
      auth: t.Optional(t.String()),
      jobId: t.Optional(t.String()),
      // Legacy name: results handlers clear it for browsers that still send it.
      // Elysia 2 decodes the cookie jar through the route schema and drops
      // undeclared cookies, so it must be declared to remain visible.
      job_id: t.Optional(t.String()),
    }),
  })
  .macro({
    auth: {
      cookie: "optionalSession",
      async derive({ request, set, status, jwt, cookie: { auth } }) {
        const unauthorized = () => {
          if (isHtmlPageRequest(request)) {
            set.headers.location = `${WEBROOT}/login`;
            return status(302, {
              success: false,
              message: "Redirecting to login",
            });
          }

          return status(401, {
            success: false,
            message: "Unauthorized",
          });
        };

        if (!auth.value) {
          return unauthorized();
        }
        const user = await jwt.verify(auth.value);
        if (!user) {
          auth.remove();
          return unauthorized();
        }
        return {
          success: true,
          user,
        };
      },
    },
  });
