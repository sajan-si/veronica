import { getAuth } from "@clerk/nextjs/server";
import { prisma } from "@/app/utils/prisma";
import { amountsAt } from "@/lib/portions.mjs";

export default async function handler(req,res) {
  res.setHeader("Cache-Control","private, no-store");
  const {userId} = getAuth(req);
  if (!userId) return res.status(401).json({error:"Please sign in."});
  try {
    if (req.method === "GET") {
      const since = new Date(Date.now()-31*86400000);
      const rows = await prisma.foodConsumption.findMany({
        where:{userId,consumedAt:{gte:since}}, orderBy:{consumedAt:"desc"},
        select:{id:true,productName:true,portion:true,unit:true,consumedAt:true,nutrition:true},
      });
      return res.status(200).json(rows);
    }
    const {id,portion,unit} = req.body || {};
    if (typeof id !== "string" || !id) return res.status(400).json({error:"Select a record."});
    if (req.method === "DELETE") {
      const result = await prisma.foodConsumption.deleteMany({where:{id,userId}});
      return res.status(result.count?200:404).json({success:!!result.count});
    }
    if (req.method !== "POST") return res.status(405).end();
    if (!Number.isFinite(portion) || portion<=0 || portion>100000 || !["g","ml"].includes(unit))
      return res.status(400).json({error:"Enter a positive amount in g or ml."});
    const scan = await prisma.productSearch.findFirst({where:{id,userId},select:{productName:true,aiData:true}});
    if (!scan) return res.status(404).json({error:"Scan unavailable."});
    const nutrition = amountsAt(scan.aiData,portion,unit);
    if (!nutrition) return res.status(422).json({error:"This label needs a readable serving or standard quantity."});
    const row = await prisma.foodConsumption.create({data:{userId,productName:scan.productName || "Food",portion,unit,nutrition}});
    return res.status(201).json(row);
  } catch { return res.status(500).json({error:"Could not update your food log."}); }
}
