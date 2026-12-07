import type { NextConfig } from "next";
import { basePath, exportForPages } from "./lib/public-assets";

const config: NextConfig = {
  devIndicators: false,
  ...(exportForPages && {
    output: "export",
    basePath,
    trailingSlash: true,
    images: { unoptimized: true }
  })
};

export default config;
