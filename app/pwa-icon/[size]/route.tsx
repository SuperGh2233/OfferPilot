import { renderAppIcon } from "@/lib/pwa/app-icon";

const PWA_ICON_SIZES = ["192", "512"] as const;
export const dynamicParams = false;

export function generateStaticParams() {
  return PWA_ICON_SIZES.map((size) => ({ size }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  return renderAppIcon(Number(size));
}
