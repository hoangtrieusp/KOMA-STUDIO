import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const webNodeModules = path.join(import.meta.dirname, "node_modules");
process.env.NODE_PATH = process.env.NODE_PATH
  ? `${webNodeModules}${path.delimiter}${process.env.NODE_PATH}`
  : webNodeModules;
require("node:module").Module._initPaths();

const nextVitals = require("eslint-config-next/core-web-vitals");
const nextTs = require("eslint-config-next/typescript");

const eslintConfig = [...nextVitals, ...nextTs];

export default eslintConfig;
