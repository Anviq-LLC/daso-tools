import { createRequire as testCreateRequire } from 'node:module'; const require = testCreateRequire(import.meta.url);

// lib/approved-lv-descriptions.ts
var LV_DESCRIPTION_PROJECT_ID = "3df552ac-37a8-4eb4-a871-4178e659baf4";
var APPROVED_LV_DESCRIPTIONS = [
  {
    "id": "8f42910b-1d0e-4a49-955b-c6636059bf89",
    "number": "1.02.001.20",
    "before": "wie vor, jedoch UG2",
    "after": "Axialventilatoren UG2 Baureihe Novax ACN"
  },
  {
    "id": "c2881a0f-2c43-4679-a97f-c22275b7f79b",
    "number": "1.02.001.30",
    "before": "wie vor, jedoch UG3",
    "after": "Axialventilatoren UG3 Baureihe Novax ACN"
  },
  {
    "id": "4cc34139-7c7f-4bea-8c3c-f81ccdbe2bab",
    "number": "1.02.001.50",
    "before": "wie vor, jedoch UG3",
    "after": "Hocheffiziente Axialventilatoren UG3"
  },
  {
    "id": "9a9ff716-c43f-4eab-9b1c-acebf4d3a7a3",
    "number": "1.03.010.20",
    "before": "wie vor, jedoch: 501 - 1000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 501 - 1000 mm"
  },
  {
    "id": "b9735ca3-eef8-4436-a173-e328db9fc005",
    "number": "1.03.010.30",
    "before": "wie vor, jedoch: 1001 - 1500 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 1001 - 1500 mm"
  },
  {
    "id": "72f7d45e-a181-4649-9ebf-39394caa7e0e",
    "number": "1.03.010.40",
    "before": "wie vor, jedoch: 1501 - 2000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge 1501 - 2000 mm"
  },
  {
    "id": "0053105e-5b72-449c-89e6-401b6ee894d5",
    "number": "1.03.010.50",
    "before": "wie vor, jedoch: > 2000 mm",
    "after": "Gerade Kan\xE4le, rechteckig, Kantenl\xE4nge > 2000 mm"
  },
  {
    "id": "26cba33c-9a1a-497c-9a4a-d73bba673056",
    "number": "1.03.010.70",
    "before": "wie vor, jedoch: 501 - 1000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 501 - 1000 mm"
  },
  {
    "id": "246175b7-2465-4ecd-9451-ef9fbb16c66c",
    "number": "1.03.010.80",
    "before": "wie vor, jedoch: 1001 - 1500 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 1001 - 1500 mm"
  },
  {
    "id": "962c5ffd-dac1-4c3b-b8c3-c453b4558c78",
    "number": "1.03.010.90",
    "before": "wie vor, jedoch: 1501 - 2000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, Kantenl\xE4nge 1501 - 2000 mm"
  },
  {
    "id": "048bb697-7a74-4bb2-8ad6-4f76fc70523f",
    "number": "1.03.010.100",
    "before": "l\xE4ngste Kantenl\xE4nge: > 2000 mm",
    "after": "Formst\xFCcke f\xFCr Kan\xE4le, l\xE4ngste Kantenl\xE4nge: > 2000 mm"
  },
  {
    "id": "b1cb86c3-ae76-4336-9679-d87b80664331",
    "number": "1.03.010.120",
    "before": "wie vor jedoch, 200 x 100 mm",
    "after": "Revisions\xF6ffnung 200 x 100 mm"
  },
  {
    "id": "67b51b89-2c08-4b69-afae-5ceeaf01cc55",
    "number": "1.03.010.130",
    "before": "wie vor jedoch, 300 x 200 mm",
    "after": "Revisions\xF6ffnung 300 x 200 mm"
  },
  {
    "id": "a6756b78-8b3b-4563-9dff-59e339d4e47b",
    "number": "1.03.010.140",
    "before": "wie vor jedoch, 400 x 300 mm",
    "after": "Revisions\xF6ffnung 400 x 300 mm"
  },
  {
    "id": "1a256b05-3918-4f27-84d5-7e34cb5fa9e4",
    "number": "1.03.010.150",
    "before": "wie vor jedoch, 500 x 400 mm",
    "after": "Revisions\xF6ffnung 500 x 400 mm"
  },
  {
    "id": "a2e415f5-109b-46d0-9be9-e74766d812d6",
    "number": "1.03.010.160",
    "before": "wie vor jedoch, 600 x 500 mm",
    "after": "Revisions\xF6ffnung 600 x 500 mm"
  },
  {
    "id": "afd2a69f-6cc5-4015-87d3-7d0beec4279f",
    "number": "1.03.020.20",
    "before": "wie vor jedoch, NW 100",
    "after": "Wickelfalzrohr NW 100"
  },
  {
    "id": "ad289f07-9849-43a6-8c49-13b8e1f6bc8d",
    "number": "1.03.020.30",
    "before": "wie vor jedoch, NW 125",
    "after": "Wickelfalzrohr NW 125"
  },
  {
    "id": "044f5dae-1ff0-43a9-80b5-4efb9f3976a9",
    "number": "1.03.020.40",
    "before": "wie vor jedoch, NW 160",
    "after": "Wickelfalzrohr NW 160"
  },
  {
    "id": "2ac3bb27-d644-4196-b0e4-cbf2f339b2e4",
    "number": "1.03.020.50",
    "before": "wie vor jedoch, NW 200",
    "after": "Wickelfalzrohr NW 200"
  },
  {
    "id": "be2eafc0-b33d-41a8-8b06-28b5b489dee0",
    "number": "1.03.020.60",
    "before": "wie vor jedoch, NW 250",
    "after": "Wickelfalzrohr NW 250"
  },
  {
    "id": "db1b9711-44ab-4076-a258-6405b0201514",
    "number": "1.03.020.70",
    "before": "wie vor jedoch, NW 300",
    "after": "Wickelfalzrohr NW 300"
  },
  {
    "id": "5db5caa4-d93d-4c5d-9919-b8487c04e56e",
    "number": "1.03.020.80",
    "before": "wie vor jedoch, NW 315",
    "after": "Wickelfalzrohr NW 315"
  },
  {
    "id": "3defe042-c794-42a7-91f9-fc3afa7f5e6e",
    "number": "1.03.030.20",
    "before": "wie vor jedoch: NW 150",
    "after": "Flexibles Aluminiumrohr NW 150"
  },
  {
    "id": "31f0e732-5147-4e9a-8442-9a6dfb4a10cf",
    "number": "1.03.030.30",
    "before": "wie vor jedoch: NW 200",
    "after": "Flexibles Aluminiumrohr NW 200"
  },
  {
    "id": "0a7a981a-bc5e-44e7-8893-829b60f93dbc",
    "number": "1.03.040.20",
    "before": "wie vor jedoch: NW 100",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 100"
  },
  {
    "id": "41a701a1-3636-4f14-b8fe-bd571a0d67c0",
    "number": "1.03.040.30",
    "before": "wie vor jedoch: NW 125",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 125"
  },
  {
    "id": "ad8b1098-fa93-4e2f-afb9-00516646141c",
    "number": "1.03.040.50",
    "before": "wie vor jedoch: NW 160",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 160"
  },
  {
    "id": "6202852a-5ce3-4747-aec5-03f76c5b859a",
    "number": "1.03.040.51",
    "before": "wie vor jedoch: NW 200",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 200"
  },
  {
    "id": "053156e8-1978-40eb-90a4-8be92308c8f0",
    "number": "1.03.040.52",
    "before": "wie vor jedoch: NW 250",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 250"
  },
  {
    "id": "1b31e496-9820-43a8-9036-69125e7348ed",
    "number": "1.03.040.53",
    "before": "wie vor jedoch: NW 315",
    "after": "Wickelfalz-Bogen mit Dichtungen NW 315"
  },
  {
    "id": "963f7572-ffdc-4cfa-bd0e-bb195660f07f",
    "number": "1.03.040.70",
    "before": "wie vor jedoch: NW 100",
    "after": "Wickelfalz - T - St\xFCck NW 100 / Abg. 90\xB0"
  },
  {
    "id": "7b16288d-38f9-4d8b-ba01-d423e7904461",
    "number": "1.03.040.80",
    "before": "wie vor jedoch: NW 125",
    "after": "Wickelfalz - T - St\xFCck NW 125 / Abg. 90\xB0"
  },
  {
    "id": "185a22e0-0566-4b3a-a0ad-065811366728",
    "number": "1.03.040.100",
    "before": "wie vor jedoch: NW 160",
    "after": "Wickelfalz - T - St\xFCck NW 160 / Abg. 90\xB0"
  },
  {
    "id": "7b8a4131-bf7b-4e6d-9a92-56b2dcfd350a",
    "number": "1.03.040.101",
    "before": "wie vor jedoch: NW 200",
    "after": "Wickelfalz - T - St\xFCck NW 200 / Abg. 90\xB0"
  },
  {
    "id": "0bd6440d-6802-4996-9f8e-de56a0373d31",
    "number": "1.03.040.102",
    "before": "wie vor jedoch: NW 250",
    "after": "Wickelfalz - T - St\xFCck NW 250 / Abg. 90\xB0"
  },
  {
    "id": "6df3496c-1bd4-4254-8f5a-9e00908833cf",
    "number": "1.03.040.103",
    "before": "wie vor jedoch: NW 315",
    "after": "Wickelfalz - T - St\xFCck NW 315 / Abg. 90\xB0"
  },
  {
    "id": "dfebc446-b10a-4522-9bd5-6fd57daf1ff1",
    "number": "1.03.040.120",
    "before": "Redu wie vor jedoch: NW 100",
    "after": "Reduzierung NW 100"
  },
  {
    "id": "85d4e946-7b55-45f4-b809-1f4b0848a2ae",
    "number": "1.03.040.130",
    "before": "wie vor jedoch: NW 125",
    "after": "Reduzierung NW 125"
  },
  {
    "id": "bf203545-f7c6-49cb-bd2b-8140371a775a",
    "number": "1.03.040.140",
    "before": "wie vor jedoch: NW 160",
    "after": "Reduzierung NW 160"
  },
  {
    "id": "cd1383d6-3dae-4c91-a58d-b711d08d4212",
    "number": "1.03.040.141",
    "before": "wie vor jedoch: NW 200",
    "after": "Reduzierung NW 200"
  },
  {
    "id": "29cb1ac2-15a3-4e48-9ae6-ac21857f9e8e",
    "number": "1.03.040.142",
    "before": "wie vor jedoch: NW 250",
    "after": "Reduzierung NW 250"
  },
  {
    "id": "873996a4-3e27-4247-b1b9-c5f43a515286",
    "number": "1.03.040.143",
    "before": "wie vor jedoch: NW 315",
    "after": "Reduzierung NW 315"
  }
];
function approvedLVDescriptionChanges(projectId, positions) {
  if (projectId !== LV_DESCRIPTION_PROJECT_ID) return [];
  const available = new Map(positions.filter((p) => p.projectId === projectId).map((p) => [p.id, p]));
  return APPROVED_LV_DESCRIPTIONS.filter((change) => {
    const position = available.get(change.id);
    return position?.number === change.number && position.description === change.before;
  });
}
export {
  APPROVED_LV_DESCRIPTIONS,
  LV_DESCRIPTION_PROJECT_ID,
  approvedLVDescriptionChanges
};
