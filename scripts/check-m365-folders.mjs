import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, entries: [] },
});
const originalFetch = globalThis.fetch;
const config = {
  M365_TENANT_ID: "test-tenant",
  M365_CLIENT_ID: "test-client",
  M365_CLIENT_SECRET: "test-secret",
  M365_DRIVE_ID: "test-drive",
  M365_ROOT_FOLDER_ID: "test-root",
};
const previousConfig = Object.fromEntries(
  Object.keys(config).map((name) => [name, process.env[name]]),
);

try {
  Object.assign(process.env, config);
  const { listM365Folders } = await server.ssrLoadModule("/src/lib/m365.server.ts");
  const root = "https://graph.microsoft.com/v1.0/drives/test-drive/items/test-root";
  const firstPage = `${root}/children?$select=id,name,webUrl,folder&$orderby=name`;
  const secondPage = `${root}/children?$skiptoken=opaque%2Btoken%3D&$orderby=name`;
  const thirdPage = `${root}/children?$skiptoken=last%2Fpage&$orderby=name`;
  const pages = new Map([
    [
      firstPage,
      {
        value: [{ id: "p", name: "PHARMALP", folder: {} }],
        "@odata.nextLink": secondPage,
      },
    ],
    [
      secondPage,
      {
        value: [{ id: "file", name: "Présentation.pdf", file: {} }],
        "@odata.nextLink": thirdPage,
      },
    ],
    [thirdPage, { value: [{ id: "z", name: "Zéphyr", folder: {} }] }],
  ]);
  const requestedPages = [];
  globalThis.fetch = async (url) => {
    if (url === "https://login.microsoftonline.com/test-tenant/oauth2/v2.0/token") {
      return Response.json({ access_token: "mock-token" });
    }
    if (url === `${root}?$select=id,name,webUrl`) {
      return Response.json({ id: "test-root", name: "Clients" });
    }
    assert.ok(pages.has(url), `Unexpected Graph request: ${url}`);
    requestedPages.push(url);
    return Response.json(pages.get(url));
  };

  const result = await listM365Folders();
  assert.deepEqual(requestedPages, [firstPage, secondPage, thirdPage]);
  assert.deepEqual(
    result.folders.map(({ name }) => name),
    ["PHARMALP", "Zéphyr"],
  );

  pages.get(firstPage)["@odata.nextLink"] = "https://example.invalid/suite";
  await assert.rejects(listM365Folders(), /lien de pagination inattendu/);
  pages.get(firstPage)["@odata.nextLink"] = firstPage;
  await assert.rejects(listM365Folders(), /même page/);
  console.log("Microsoft 365 folder pagination checks passed.");
} finally {
  globalThis.fetch = originalFetch;
  for (const [name, value] of Object.entries(previousConfig)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await server.close();
}
