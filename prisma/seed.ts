import "dotenv/config";
import prisma from "../src/lib/prisma";

const catalogue: { act: string; services: string[] }[] = [
  {
    act: "Maharashtra Shops & Establishment Act",
    services: [
      "Registration/Renewal of Shops License",
      "Display of Notices",
      "Maintenance of Lime Wash Register",
      "Notice of Holidays",
      "Maintenance of Inspection Book",
    ],
  },
  {
    act: "Factories Act",
    services: [
      "Factory License & Plan Approval",
      "Maintenance of Registers & Records",
      "Inspection Handling",
    ],
  },
  {
    act: "MPCB Consent",
    services: [
      "Consent to Establish & Operate",
      "Maintenance of Registers & Records",
      "Inspection Handling",
    ],
  },
  {
    act: "Contract Labour Act",
    services: [
      "Registration/Renewal under CLA",
      "Contractor License/Renewal under CLA",
      "Maintenance of Registers & Records",
      "Inspection Handling",
      "Annual Return",
    ],
  },
  {
    act: "Employees' State Insurance Act",
    services: [
      "Allotment of ESI Code",
      "TIC Generation & Pehchan Card",
      "Monthly ESIC Challan Generation",
      "Employee Benefit Assistance",
      "C-18 & 45A Hearings",
      "Inspection Handling",
    ],
  },
  {
    act: "Provident Fund Act",
    services: [
      "Allotment of PF Code",
      "UAN Generation",
      "PF Challan Generation",
      "KYC Updating",
      "7A, 7Q & 14B Hearings",
      "PF Claim Settlement (Withdrawal, Transfer, Pension, EDLI)",
      "Monthly PF Reconciliation & Annual Audit",
      "Inspection Handling",
    ],
  },
  {
    act: "Maharashtra Labour Welfare Fund Act",
    services: [
      "Allotment of MLWF Code",
      "Preparation & Submission of Contributions",
      "Inspection Handling & Assessments",
    ],
  },
  {
    act: "Professional Tax Act",
    services: [
      "Allotment of PT Code",
      "Preparation of Monthly Challans",
      "Monthly/Annual Return",
      "Yearly Assessment",
    ],
  },
  {
    act: "Payment of Gratuity Act",
    services: [
      "Notice of Opening in Form A",
      "Display of Notices & Abstracts",
      "Inspection Handling",
    ],
  },
  {
    act: "Maternity Benefit Act",
    services: [
      "Maintaining Register in Form A",
      "Display of Abstracts",
      "Inspection Handling",
    ],
  },
  {
    act: "Equal Remuneration Act",
    services: ["Maintaining Register in Form D"],
  },
  {
    act: "Payment of Wages Act",
    services: [
      "Maintenance of Registers & Records",
      "Display of Notice/Abstract",
      "Inspection Handling",
    ],
  },
  {
    act: "Payment of Bonus Act",
    services: [
      "Maintenance of Registers & Records",
      "Display of Notice/Abstract",
      "Inspection Handling",
      "Annual Return",
    ],
  },
  {
    act: "Minimum Wages Act",
    services: [
      "Maintenance of Registers & Records",
      "Display of Notice/Abstract",
      "Inspection Handling",
    ],
  },
  {
    act: "Building & Other Construction Workers Act",
    services: [
      "Registration/Renewal under BOCW",
      "Maintenance of Registers & Records",
      "Inspection Handling",
      "Annual Return",
    ],
  },
];

async function main() {
  for (const entry of catalogue) {
    const act = await prisma.act.upsert({
      where: { name: entry.act },
      update: {},
      create: { name: entry.act },
    });

    for (const serviceName of entry.services) {
      await prisma.service.upsert({
        where: { actId_name: { actId: act.id, name: serviceName } },
        update: {},
        create: { name: serviceName, actId: act.id },
      });
    }
  }

  const acts = await prisma.act.count();
  const services = await prisma.service.count();
  console.log(`Seeded: ${acts} acts, ${services} services`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());