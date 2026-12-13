import { readTableEvidence } from "./tableEvidence.mjs";
import { readOcrEvidence } from "./ocrEvidence.mjs";

export async function preprocessLabel(buffer) {
  try {
    const { default: sharp } = await import("sharp");
    const original = await sharp(buffer, { limitInputPixels: 25_000_000 }).rotate().flatten({ background: "#ffffff" }).toBuffer();
    const meta = await sharp(original).metadata();
    // Only trim a background whose four corners are near-white; never apply
    // arbitrary colour thresholding to a dark package or a camera scene.
    const { data, info } = await sharp(original).resize(32,32,{fit:"fill"}).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const corners = [0,31,31*32,32*32-1];
    const white = corners.every(i => Array.from(data.subarray(i*info.channels,(i+1)*info.channels)).every(v=>v>=240));
    if (!white) return { buffer, changed:false, blank:false };
    const stats = await sharp(original).stats();
    if (stats.channels.every(c=>c.stdev<2)) return {buffer,changed:false,blank:true};
    const trimmed = await sharp(original).trim({background:"#ffffff",threshold:18}).toBuffer({resolveWithObject:true});
    if (trimmed.info.width < 80 || trimmed.info.height < 60 || trimmed.info.width*trimmed.info.height >= meta.width*meta.height*.9) return {buffer,changed:false,blank:false};
    return {buffer:await sharp(trimmed.data).resize({width:2200,height:2200,fit:"inside",withoutEnlargement:false}).png().toBuffer(),changed:true,blank:false};
  } catch {
    return {buffer,changed:false,blank:false};
  }
}
export async function extractLabelEvidence(buffer, budgetMs = 12000, { fullPhoto = false } = {}) {
  let worker;
  let timer;
  let stopped = false;
  const stop = async () => { if (worker) await worker.terminate().catch(()=>{}); };
  const run = async () => {
    const [{ default: sharp }, { createWorker }] = await Promise.all([import("sharp"),import("tesseract.js")]);
    // Keep the full image pass lightweight. A close-up can use the larger
    // resolution and green channel for small print on dark wrappers.
    const edge = fullPhoto ? 1200 : 2000;
    let pipeline = sharp(buffer,{limitInputPixels:25_000_000}).rotate()
      .resize({width:edge,height:edge,fit:"inside"});
    if (fullPhoto) {
      pipeline = pipeline.greyscale().normalise();
    } else {
      // Green often preserves bright yellow text on purple packaging.
      const stats = await sharp(await pipeline.clone().resize(64,64).png().toBuffer()).stats();
      if (stats.channels.every(c=>c.stdev<2) || stopped) return readOcrEvidence("");
      pipeline = pipeline.extractChannel("green").normalise();
      if (stats.channels[1]?.mean < 128) pipeline = pipeline.negate();
    }
    const enhanced = await pipeline.png().toBuffer();
    if (stopped) return readOcrEvidence("");
    worker = await createWorker("eng",1,{langPath:process.cwd(),gzip:false,cacheMethod:"none",errorHandler:()=>{}});
    if (stopped) { await stop(); return readOcrEvidence(""); }
    await worker.setParameters({tessedit_pageseg_mode:"6",user_defined_dpi:"300"});
    const result = await worker.recognize(enhanced, {}, { text: true, tsv: true });
    if (stopped) return readOcrEvidence("");
    const evidence = readTableEvidence(result.data.tsv) || readOcrEvidence(result.data.text);
    // Confidence is not a calibrated probability; use this only as a gate.
    if (result.data.confidence < 55) return {...evidence,cells:{},lowConfidence:true};
    return evidence;
  };
  try {
    return await Promise.race([
      run(),
      new Promise(resolve=>{timer=setTimeout(()=>{stopped=true;resolve(readOcrEvidence(""));},budgetMs);}),
    ]);
  } catch {
    return readOcrEvidence("");
  } finally {
    stopped=true;clearTimeout(timer);await stop();
  }
}

// Read an actual EAN-13 symbol from the original pixels. A printed number
// guessed by the language model is never enough to link a catalogue entry.
export async function checkPhotoIngredients(buffer, product) {
  try {
    const [{default: sharp}, zxing, {compareLabelIngredients}] = await Promise.all([
      import("sharp"), import("@zxing/library"), import("./indiaCatalogue.mjs"),
    ]);
    const {data,info} = await sharp(buffer,{limitInputPixels:25_000_000}).rotate()
      .flatten({background:"#fff"}).resize({width:2048,height:2048,fit:"inside",withoutEnlargement:true})
      .greyscale().raw().toBuffer({resolveWithObject:true});
    const pixels = new Uint8ClampedArray(data.buffer,data.byteOffset,data.length);
    const source = new zxing.RGBLuminanceSource(pixels,info.width,info.height);
    const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(source));
    const code = new zxing.EAN13Reader().decode(bitmap,new Map([[zxing.DecodeHintType.TRY_HARDER,true]])).getText();
    return compareLabelIngredients(code,product);
  } catch {
    // Most close-up label photos contain no readable barcode.
    return null;
  }
}
