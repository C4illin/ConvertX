import Elysia from "elysia";

import { userService } from "./user";

export const healthcheck = new Elysia().use(userService).get(
  "/healthcheck",
  {
    auth: false,
  },
  () => {
    return { status: "ok" };
  },
);
