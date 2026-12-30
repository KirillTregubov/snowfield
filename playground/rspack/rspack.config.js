export default {
  entry: "./src/main.js",
  output: { clean: true },
  // Live reload at the page's own address, so it also works from a phone.
  devServer: { client: { webSocketURL: "auto://0.0.0.0:0/ws" } },
};
