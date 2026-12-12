import { getAuth } from "@clerk/nextjs/server";
import { prisma } from "@/app/utils/prisma";

function field(input, max = 200) {
  if (input == null) return "";
  if (typeof input !== "string" || input.length > max) throw new TypeError();
  return input.trim();
}
function preferences(input) {
  return {
    name: field(input.name, 80),
    dietaryPreferences: field(input.dietaryPreferences),
    allergies: field(input.allergies, 500),
  };
}
function cleanProfile(body) {
  const data = {...preferences(body), email: field(body.email, 254), diseases: field(body.diseases,500)};
  if (!data.name) data.name = "My profile";
  if (body.household !== undefined) {
    const {members, active} = body.household;
    if (!Array.isArray(members) || members.length > 10 ||
        !Number.isInteger(active) || active < 0 || active > members.length) throw new TypeError();
    data.household = {members:members.map(preferences), active};
    if (data.household.members.some(member => !member.name)) throw new TypeError();
  }
  return data;
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","private, no-store");
  const {userId} = getAuth(req);
  if (!userId) return res.status(401).json({error:"Please sign in."});
  const where = {userId};
  try {
    if (req.method === "GET") {
      return res.status(200).json(await prisma.userProfile.findUnique({where}) || {});
    }
    if (req.method !== "POST" && req.method !== "PUT") return res.status(405).end();
    let data;
    try { data = cleanProfile(req.body); }
    catch { return res.status(400).json({error:"Check profile names and lengths."}); }
    const result = await prisma.userProfile.upsert({where, update:data, create:{...data,userId}});
    return res.status(200).json(result);
  } catch {
    return res.status(500).json({error:"Your profile could not be loaded or saved."});
  }
}
