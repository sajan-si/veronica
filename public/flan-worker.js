// Dedicated module worker, started only after the user requests a summary.
self.onmessage = async ({data: sentences}) => {
  try {
    const {pipeline, env} = await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js');
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/';
    const generate = await pipeline('text2text-generation', 'Xenova/flan-t5-small', {
      quantized: true,
      progress_callback: event => {
        if (event.status === 'progress') self.postMessage({status:'loading', file:event.file,
          percent:Math.floor(event.progress || 0)});
      },
    });
    self.postMessage({status:'generating'});
    const prompt = 'Copy one to three complete sentences that best explain why this food received its grade. Copy them exactly.\n' + sentences.join(' ');
    const [result] = await generate(prompt, {max_new_tokens:100, do_sample:false});
    self.postMessage({status:'done', text:result.generated_text});
  } catch {
    self.postMessage({status:'failed'});
  }
};
