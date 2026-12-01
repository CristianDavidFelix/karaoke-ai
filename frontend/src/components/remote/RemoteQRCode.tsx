import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/utils/api';
import { Modal } from '@/components/ui/Modal';

interface QRData {
  url: string;
  qr: string; // base64 data URI
}

export function RemoteQRCode() {
  const [show, setShow] = useState(false);

  const { data, isLoading } = useQuery<QRData>({
    queryKey: ['remote-qr'],
    queryFn: () => api.get('/api/remote/qr').then((r) => r.data),
    enabled: show,
    staleTime: 60_000,
  });

  return (
    <>
      <button
        onClick={() => setShow(true)}
        className="flex items-center gap-2 panel rounded-xl px-3 py-2 text-white/50 hover:text-white/80 transition-all text-sm font-body"
      >
        <Smartphone size={15} />
        Control desde el celular
      </button>

      <Modal open={show} onClose={() => setShow(false)} title="Control desde el celular" maxWidth="max-w-sm">
        <div className="text-center">
          {isLoading ? (
            <div className="w-48 h-48 bg-white/5 rounded-xl mx-auto animate-pulse" />
          ) : data ? (
            <>
              <div className="bg-white p-3 rounded-xl inline-block mb-4">
                <img src={data.qr} alt="Código QR del control remoto" className="w-48 h-48" />
              </div>
              <p className="text-white/60 text-sm font-body mb-1">Escanéalo con el celular</p>
              <p className="text-white/55 text-xs font-body mb-3">Tiene que estar en el mismo Wi-Fi</p>
              <div className="panel rounded-lg px-3 py-2">
                <span className="text-brand-300 text-xs font-mono break-all">{data.url}</span>
              </div>
            </>
          ) : (
            <p className="text-white/60 text-sm">No se pudo generar el código QR</p>
          )}
        </div>
      </Modal>
    </>
  );
}
