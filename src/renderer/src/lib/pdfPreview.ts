import * as pdfjs from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();

export async function renderPdfPage(
  dataUrl: string,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  maxWidth: number,
  rotation = 0
) {
  const data = Uint8Array.from(atob(dataUrl.split(",")[1] ?? ""), (char) => char.charCodeAt(0));
  const document = await pdfjs.getDocument({ data }).promise;
  const page = await document.getPage(pageIndex + 1);
  const baseViewport = page.getViewport({ scale: 1, rotation });
  const scale = Math.max(0.2, maxWidth / baseViewport.width);
  const viewport = page.getViewport({ scale, rotation });
  const context = canvas.getContext("2d");
  if (!context) return;

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvasContext: context, viewport }).promise;
}
