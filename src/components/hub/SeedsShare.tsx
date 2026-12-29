import { useState } from 'react';
import { Copy, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { confirmPath } from '@/lib/seeds';

/** The link and QR code a facilitator shows to the people who took part. */
const SeedsShare = ({ claimId }: { claimId: string }) => {
  const [qr, setQr] = useState(false);
  const url = window.location.origin + confirmPath(claimId);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied. Share it with the people who took part.');
    } catch {
      window.getSelection()?.selectAllChildren(document.getElementById(`seed-link-${claimId}`)!);
      toast.error('Could not copy. The link is selected, so you can copy it yourself.');
    }
  };
  return (
    <div className="mt-2 rounded-lg bg-muted/40 p-3">
      <p id={`seed-link-${claimId}`} className="mb-2 break-all text-[13px]">{url}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copy}><Copy className="mr-2 h-4 w-4" /> Copy link</Button>
        <Button size="sm" variant="outline" aria-expanded={qr} onClick={() => setQr((v) => !v)}><QrCode className="mr-2 h-4 w-4" /> {qr ? 'Hide QR code' : 'Show QR code'}</Button>
      </div>
      {qr && <div className="mt-3 inline-block rounded-lg bg-white p-3"><QRCodeSVG value={url} size={220} title="QR code to confirm this activity" /></div>}
    </div>
  );
};

export default SeedsShare;
