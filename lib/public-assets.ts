const pagesPath = process.env.NEXT_PUBLIC_PAGES_BASE_PATH;

export const exportForPages = Boolean(pagesPath);
export const basePath = (pagesPath ?? "").replace(/\/+$/, "");
export const studioCoverUrl = `${basePath}/studio-cover.webp`;
