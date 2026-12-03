import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/** The console against a mocked API: invite a driver, then register their unit. */
async function mockConsole(
  page: Page,
  context: BrowserContext,
  baseURL: string,
) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await context.addCookies([{ name: "cg.locale", value: "en", url: baseURL }]);
  const state = {
    invited: [] as Record<string, unknown>[],
    registrations: [] as Record<string, unknown>[],
    pairings: [] as { deviceId: string; userId: string }[],
    failPairing: false,
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": baseURL,
      "access-control-allow-credentials": "true",
    };
    const reply = (data: unknown, status = 200, pagination = {}) =>
      route.fulfill({
        status,
        headers,
        json: { data, meta: { pagination }, error: null },
      });
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          ...headers,
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
        },
      });
      return;
    }
    const path = url.pathname;
    if (path.endsWith("/auth/csrf")) return reply({ csrfToken: "csrf-demo" });
    if (path.endsWith("/auth/me")) {
      return reply({
        userId: "demo-admin",
        role: "ADMIN",
        accountState: "ACTIVE",
        firstName: "Demo",
        lastName: "Admin",
        email: "demo@example.test",
        sessionPolicy: {
          idleTimeoutSeconds: 1800,
          warningSeconds: 120,
          countdownSeconds: 60,
          activityHeartbeatSeconds: 60,
        },
      });
    }
    if (path.endsWith("/admin/users") && request.method() === "POST") {
      const input = request.postDataJSON();
      state.invited.push(input);
      return reply(
        {
          id: "driver-new",
          ...input,
          status: "INVITED",
          accountState: "INVITED",
          mfaEnabled: false,
          createdAt: new Date().toISOString(),
        },
        201,
      );
    }
    if (path.endsWith("/admin/devices/serial-suggestion")) {
      return reply({ serialNumber: "NK-007" });
    }
    if (path.endsWith("/admin/devices") && request.method() === "POST") {
      const input = request.postDataJSON();
      state.registrations.push(input);
      return reply(
        {
          device: { id: "unit-new", ...input, status: "ACTIVE" },
          secret: "issued-once-secret",
        },
        201,
      );
    }
    const pairing = path.match(/\/admin\/devices\/([^/]+)\/pair$/);
    if (pairing) {
      if (state.failPairing) {
        return route.fulfill({
          status: 422,
          headers,
          json: {
            data: null,
            error: { code: "DEVICE_PAIRING_INVALID", message: "Invalid" },
          },
        });
      }
      state.pairings.push({
        deviceId: pairing[1]!,
        userId: request.postDataJSON().userId,
      });
      return reply({ id: pairing[1], pairedUserId: "driver-new" });
    }
    // Lists and counters of the users page: empty.
    return reply([], 200, {
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 0,
    });
  });
  return state;
}

async function inviteNour(page: Page) {
  await page.goto("/dashboard/drivers");
  await page.getByRole("button", { name: "Invite user" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Invite a user" });
  await expect(dialog.getByText("Step 1 of 2 · Account")).toBeVisible();
  await dialog.getByLabel("Email address").fill("nour@example.test");
  await dialog.getByLabel("First name").fill("Nour");
  await dialog.getByLabel("Last name").fill("Ben Ali");
  await dialog.getByRole("button", { name: "Send and continue" }).click();
  return page.getByRole("dialog", { name: "Nour Ben Ali's cabin unit" });
}

test("inviting a driver registers and assigns their unit as step 2", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockConsole(page, context, baseURL!);
  const unit = await inviteNour(page);

  await expect(unit.getByText("Step 2 of 2 · Cabin unit")).toBeVisible();
  await expect(unit.getByLabel("Unit name")).toHaveValue("Nour Ben Ali's car");
  await unit.getByRole("button", { name: "Generate" }).click();
  await expect(
    unit.getByRole("textbox", { name: "Serial number" }),
  ).toHaveValue("NK-007");
  await unit.getByRole("button", { name: "Create and assign" }).click();

  const secret = page.getByRole("dialog", { name: "Signing secret" });
  await expect(secret.getByText("issued-once-secret")).toBeVisible();
  await expect(
    secret.getByText(
      // An absolute URL: the dashboard runs on another machine.
      /python -m gateway\.configure --api https?:\/\/\S+\/api\/v1 --serial NK-007 --driver "Nour Ben Ali"/,
    ),
  ).toBeVisible();
  expect(state.invited).toEqual([
    {
      email: "nour@example.test",
      firstName: "Nour",
      lastName: "Ben Ali",
      role: "DRIVER",
    },
  ]);
  expect(state.registrations).toEqual([
    { serialNumber: "NK-007", label: "Nour Ben Ali's car" },
  ]);
  expect(state.pairings).toEqual([
    { deviceId: "unit-new", userId: "driver-new" },
  ]);
});

test("the unit step can be skipped, the invitation stays sent", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockConsole(page, context, baseURL!);
  const unit = await inviteNour(page);
  await unit.getByRole("button", { name: "Later" }).click();
  await expect(unit).toBeHidden();
  expect(state.invited).toHaveLength(1);
  expect(state.registrations).toHaveLength(0);
});

test("a unit registered but not assigned still shows its secret once", async ({
  page,
  context,
  baseURL,
}) => {
  const state = await mockConsole(page, context, baseURL!);
  state.failPairing = true;
  const unit = await inviteNour(page);
  await unit.getByRole("textbox", { name: "Serial number" }).fill("nk-008");
  await unit.getByRole("button", { name: "Create and assign" }).click();

  const secret = page.getByRole("dialog", { name: "Signing secret" });
  await expect(secret.getByText("issued-once-secret")).toBeVisible();
  // Not assigned: no dashboard command for a driver who does not have it.
  await expect(secret.getByText(/gateway\.configure/)).toHaveCount(0);
  await expect(
    page.getByText("Unit NK-008 was registered but not assigned."),
  ).toBeVisible();
});
