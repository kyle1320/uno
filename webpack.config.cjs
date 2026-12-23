const { execSync } = require("child_process");
const path = require("path");

const webpack = require("webpack");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const nodeExternals = require("webpack-node-externals");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const FaviconsWebpackPlugin = require("favicons-webpack-plugin");

module.exports = function (env, argv) {
  const mode = argv.mode || "development";
  const isProduction = mode === "production";
  // const isDevelopment = mode === "development";
  const cloudflare = !!env.cloudflare;
  const commit =
    (cloudflare && process.env.WORKERS_CI_COMMIT_SHA) ||
    process.env.GITHUB_SHA ||
    execSync("git rev-parse HEAD", { encoding: "utf8" });
  const BUILD_NUMBER = commit.substring(0, 7);

  const template = `<!DOCTYPE html>
  <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Play Uno</title>
    </head>
    <body>
      <div id="root"></div>
    </body>
  </html>`;

  const client = {
    mode,
    entry: "./src/client/index.tsx",
    devtool: isProduction ? "source-map" : "inline-source-map",
    module: {
      rules: [
        {
          test: /\.s?css$/,
          use: [MiniCssExtractPlugin.loader, "css-loader", "sass-loader"]
        },
        {
          test: /\.tsx?$/,
          use: "ts-loader"
        },
        {
          test: /\.(png|jpg)$/,
          type: "asset/resource"
        }
      ]
    },
    resolve: {
      extensions: [".ts", ".tsx", ".js"]
    },
    plugins: [
      new webpack.DefinePlugin({
        BUILD_NUMBER: JSON.stringify(BUILD_NUMBER)
      }),
      new HtmlWebpackPlugin({
        filename: "index.html",
        templateContent: template
      }),
      new MiniCssExtractPlugin({
        filename: "[name].[contenthash].css",
        chunkFilename: "[id].css"
      }),
      isProduction &&
        new FaviconsWebpackPlugin({
          logo: "./assets/icon.png",
          favicons: {
            appName: "Uno",
            appShortName: "Uno",
            appDescription: "",
            theme_color: "#ED1C24",
            background: "#ED1C24",
            start_url: "/",
            orientation: "any",
            display: "fullscreen"
          }
        })
    ].filter(Boolean),
    output: {
      filename: "[name].[contenthash].js",
      path: path.resolve(__dirname, cloudflare ? "dist-cloudflare/public" : "dist/public"),
      publicPath: "/",
      clean: true
    }
  };

  if (cloudflare) {
    return [
      client,
      {
        mode,
        entry: "./src/worker/index.ts",
        target: "webworker",
        experiments: { outputModule: true },
        externalsType: "module",
        externals: { "cloudflare:workers": "cloudflare:workers" },
        module: {
          rules: [{ test: /\.ts$/, loader: "ts-loader", options: { configFile: "tsconfig.worker.json" } }]
        },
        resolve: { extensions: [".ts", ".js"] },
        plugins: [new webpack.DefinePlugin({ BUILD_NUMBER: JSON.stringify(BUILD_NUMBER) })],
        output: {
          filename: "worker.mjs",
          path: path.resolve(__dirname, "dist-cloudflare"),
          library: { type: "module" }
        }
      }
    ];
  }

  const server = {
    mode,
    entry: "./src/server/index.ts",
    devtool: isProduction ? "source-map" : "inline-source-map",
    module: {
      rules: [
        {
          test: /\.ts$/,
          use: "ts-loader"
        }
      ]
    },
    node: {
      __dirname: false
    },
    target: "node",
    resolve: {
      extensions: [".ts", ".tsx", ".js"]
    },
    plugins: [
      new webpack.DefinePlugin({
        BUILD_NUMBER: JSON.stringify(BUILD_NUMBER)
      })
    ],
    externals: [nodeExternals()],
    output: {
      filename: "server.js",
      path: path.resolve(__dirname, "dist"),
      clean: true
    }
  };

  return [client, server];
};
