// Older builds uploaded private label photos to a public object URL.
// Keep the old endpoint closed. New thumbnails travel only with owner history.
export default function handler(_req,res) {
  res.setHeader("Cache-Control","no-store");
  return res.status(410).json({error:"Update Veronica to save private scan history."});
}
