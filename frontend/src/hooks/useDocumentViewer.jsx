// src/hooks/useDocumentViewer.jsx — Open a document on the same page, in a window over it
//
//   const { open, viewer } = useDocumentViewer();
//   open('Income certificate.pdf', () => fetchTheFile());   // the function returns a Blob (or File)
//   ...render {viewer} anywhere in the page

import { useState, useRef, useEffect, useCallback } from 'react';
import { DocumentViewer } from '../components/common/DocumentViewer';

export function useDocumentViewer() {
  const [state, setState] = useState(null); // { title, loading, error, url, type }
  const urlRef = useRef(null);

  const close = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setState(null);
  }, []);

  // Free the file if the page goes away with the viewer open
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const open = useCallback(async (title, getFile) => {
    setState({ title, loading: true });
    try {
      const file = await getFile();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(file);
      setState({ title, url: urlRef.current, type: file.type });
    } catch (err) {
      setState({ title, error: err.message || 'We could not open this file.' });
    }
  }, []);

  const viewer = state ? <DocumentViewer {...state} onClose={close} /> : null;
  return { open, viewer };
}
