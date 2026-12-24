// TEAM_001: copies the HTML shell next to the bundled client assets
export {};
await Bun.write("./dist/client/index.html", Bun.file("./src/client/index.html"));
