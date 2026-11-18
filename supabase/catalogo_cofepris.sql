-- 1. Tabla de Principios Activos (Sustancias Farmacológicas Universales / DCI)
create table if not exists public.principios_activos (
  id                  text primary key,
  nombre              text not null,
  nombre_en           text,
  rxcui_ingrediente   text,
  created_at          timestamptz not null default now()
);

-- 2. Tabla de Catálogo de Medicamentos (Marcas y Genéricos registrados ante COFEPRIS)
create table if not exists public.catalogo_medicamentos (
  id                     text primary key,
  denominacion_generica  text not null,
  registro_sanitario     text,
  forma_farmaceutica     text,
  liberacion             text not null check (liberacion in ('inmediata', 'prolongada')),
  estado_datos           text not null default 'verificado_cofepris',
  nombres                text[] not null default '{}',
  concentraciones        text[] not null default '{}',
  created_at             timestamptz not null default now()
);

-- 3. Tabla Relacional N a N: Medicamento <-> Principios Activos
create table if not exists public.medicamento_principios (
  medicamento_id      text not null references public.catalogo_medicamentos (id) on delete cascade,
  principio_activo_id text not null references public.principios_activos (id) on delete cascade,
  concentracion       text,
  primary key (medicamento_id, principio_activo_id)
);

-- 4. Tabla de Interacciones Curadas con Fuentes Oficiales
create table if not exists public.interacciones_referencia (
  id                  text primary key,
  principio_a_id      text not null references public.principios_activos (id) on delete cascade,
  principio_b_id      text not null references public.principios_activos (id) on delete cascade,
  texto_fuente        text not null,
  fuente_nombre       text not null,
  fuente_url          text not null,
  fuente_seccion      text,
  fecha_consulta      date not null default current_date,
  validado            boolean not null default true,
  created_at          timestamptz not null default now()
);

-- RLS: Las tablas de catálogo son de lectura pública para usuarios autenticados y anónimos
alter table public.principios_activos enable row level security;
alter table public.catalogo_medicamentos enable row level security;
alter table public.medicamento_principios enable row level security;
alter table public.interacciones_referencia enable row level security;

drop policy if exists "catalogo_principios_lectura" on public.principios_activos;
create policy "catalogo_principios_lectura" on public.principios_activos for select using (true);

drop policy if exists "catalogo_medicamentos_lectura" on public.catalogo_medicamentos;
create policy "catalogo_medicamentos_lectura" on public.catalogo_medicamentos for select using (true);

drop policy if exists "catalogo_relacion_lectura" on public.medicamento_principios;
create policy "catalogo_relacion_lectura" on public.medicamento_principios for select using (true);

drop policy if exists "interacciones_referencia_lectura" on public.interacciones_referencia;
create policy "interacciones_referencia_lectura" on public.interacciones_referencia for select using (true);

-- INSERCIÓN DE 30 PRINCIPIOS ACTIVOS
insert into public.principios_activos (id, nombre, nombre_en, rxcui_ingrediente) values
('acido acetilsalicilico', 'Ácido acetilsalicílico', 'aspirin', '1191'),
('paracetamol', 'Paracetamol', 'acetaminophen', '161'),
('metformina', 'Metformina', 'metformin', '6809'),
('losartan', 'Losartán', 'losartan', '52175'),
('amlodipino', 'Amlodipino', 'amlodipine', '17767'),
('atorvastatina', 'Atorvastatina', 'atorvastatin', '83367'),
('enalapril', 'Enalapril', 'enalapril', '3827'),
('captopril', 'Captopril', 'captopril', '1998'),
('glibenclamida', 'Glibenclamida', 'glyburide', '4815'),
('levotiroxina', 'Levotiroxina', 'levothyroxine', '10582'),
('clopidogrel', 'Clopidogrel', 'clopidogrel', '32968'),
('warfarina', 'Warfarina', 'warfarin', '11289'),
('bezafibrato', 'Bezafibrato', 'bezafibrate', '1525'),
('sertralina', 'Sertralina', 'sertraline', '36437'),
('omeprazol', 'Omeprazol', 'omeprazole', '7646'),
('metamizol', 'Metamizol sódico', 'dipyrone', '3523'),
('butilhioscina', 'Butilhioscina', 'butylscopolamine', '1085787'),
('clonixinato de lisina', 'Clonixinato de lisina', 'clonixin', '2601'),
('naproxeno', 'Naproxeno', 'naproxen', '7258'),
('ibuprofeno', 'Ibuprofeno', 'ibuprofen', '5640'),
('ketorolaco', 'Ketorolaco', 'ketorolac', '35827'),
('diclofenaco', 'Diclofenaco', 'diclofenac', '3355'),
('ciprofloxacino', 'Ciprofloxacino', 'ciprofloxacin', '2551'),
('amoxicilina', 'Amoxicilina', 'amoxicillin', '723'),
('nitazoxanida', 'Nitazoxanida', 'nitazoxanide', '31819'),
('salbutamol', 'Salbutamol', 'albuterol', '435'),
('insulina glargina', 'Insulina glargina', 'insulin glargine', '274783'),
('acido clavulanico', 'Ácido clavulánico', 'clavulanic acid', '2555'),
('telmisartan', 'Telmisartán', 'telmisartan', '42355'),
('hidroclorotiazida', 'Hidroclorotiazida', 'hydrochlorothiazide', '5487')
on conflict (id) do update set
  nombre = excluded.nombre,
  nombre_en = excluded.nombre_en,
  rxcui_ingrediente = excluded.rxcui_ingrediente;

-- INSERCIÓN DE MEDICAMENTOS DEL CATÁLOGO LOCAL COFEPRIS (31 REGISTROS)
insert into public.catalogo_medicamentos (id, denominacion_generica, registro_sanitario, forma_farmaceutica, liberacion, estado_datos, nombres, concentraciones) values
('acido-acetilsalicilico', 'Ácido acetilsalicílico', '001M2001 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Aspirina", "Aspirina Protect"}', '{"100 mg", "500 mg"}'),
('paracetamol', 'Paracetamol', '528M98 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Tempra", "Tylenol", "Paracetamol"}', '{"500 mg", "750 mg", "1 g"}'),
('metformina', 'Metformina', '416M93 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Glucophage", "Dabex", "Metformina"}', '{"500 mg", "850 mg", "1000 mg"}'),
('metformina-lp', 'Metformina', '167M2003 SSA IV', 'Tabletas de liberación prolongada', 'prolongada', 'verificado_cofepris', '{"Glucophage XR", "Dabex XR", "Metformina LP", "Metformina XR"}', '{"500 mg", "750 mg", "1000 mg"}'),
('losartan', 'Losartán', '247M95 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Cozaar", "Losartán"}', '{"50 mg", "100 mg"}'),
('amlodipino', 'Amlodipino', '073M90 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Norvas", "Amlodipino"}', '{"5 mg", "10 mg"}'),
('atorvastatina', 'Atorvastatina', '201M97 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Lipitor", "Atorvastatina"}', '{"10 mg", "20 mg", "40 mg", "80 mg"}'),
('enalapril', 'Enalapril', '014M85 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Renitec", "Enalapril"}', '{"10 mg", "20 mg"}'),
('captopril', 'Captopril', '84643 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Capotén", "Captopril"}', '{"25 mg", "50 mg"}'),
('glibenclamida', 'Glibenclamida', '73673 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Daonil", "Euglucon", "Glibenclamida"}', '{"5 mg"}'),
('levotiroxina', 'Levotiroxina', '043M87 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Eutirox", "Karet", "Synthroid"}', '{"25 mcg", "50 mcg", "75 mcg", "100 mcg", "125 mcg", "150 mcg"}'),
('clopidogrel', 'Clopidogrel', '504M98 SSA IV', 'Grageas', 'inmediata', 'verificado_cofepris', '{"Plavix", "Iscover", "Clopidogrel"}', '{"75 mg"}'),
('warfarina', 'Warfarina', '42385 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Coumadin", "Warfarina"}', '{"2.5 mg", "5 mg"}'),
('bezafibrato', 'Bezafibrato', '89327 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Bezalip", "Bezafibrato"}', '{"200 mg"}'),
('sertralina', 'Sertralina', '326M93 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Altruline", "Sertex", "Sertralina"}', '{"50 mg", "100 mg"}'),
('omeprazol', 'Omeprazol', '117M89 SSA IV', 'Cápsulas', 'inmediata', 'verificado_cofepris', '{"Losec", "Inhibitron", "Omeprazol"}', '{"20 mg", "40 mg"}'),
('metamizol', 'Metamizol sódico', '17300 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Neo-Melubrina", "Prodolina", "Metamizol"}', '{"500 mg"}'),
('butilhioscina', 'Butilhioscina', '40049 SSA IV', 'Grageas', 'inmediata', 'verificado_cofepris', '{"Buscapina", "Butilhioscina"}', '{"10 mg"}'),
('clonixinato-de-lisina', 'Clonixinato de lisina', '78564 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Dorixina", "Clonixinato de lisina"}', '{"125 mg", "250 mg"}'),
('naproxeno', 'Naproxeno', '83569 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Flanax", "Dafloxen", "Naproxeno"}', '{"250 mg", "500 mg", "550 mg"}'),
('ibuprofeno', 'Ibuprofeno', '068M89 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Advil", "Motrin", "Actron", "Ibuprofeno"}', '{"200 mg", "400 mg", "600 mg", "800 mg"}'),
('ketorolaco', 'Ketorolaco', '062M90 SSA IV', 'Tabletas sublinguales', 'inmediata', 'verificado_cofepris', '{"Dolac", "Supradol", "Ketorolaco"}', '{"10 mg", "30 mg"}'),
('diclofenaco', 'Diclofenaco', '81898 SSA IV', 'Grageas', 'inmediata', 'verificado_cofepris', '{"Voltaren", "Cataflam", "Diclofenaco"}', '{"50 mg", "100 mg"}'),
('ciprofloxacino', 'Ciprofloxacino', '284M87 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Ciproxina", "Ciprofloxacino"}', '{"250 mg", "500 mg"}'),
('amoxicilina', 'Amoxicilina', '83176 SSA IV', 'Cápsulas', 'inmediata', 'verificado_cofepris', '{"Amoxil", "Penamox", "Amoxicilina"}', '{"500 mg"}'),
('nitazoxanida', 'Nitazoxanida', '065M96 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Daxon", "Paramix", "Nitazoxanida"}', '{"500 mg"}'),
('salbutamol', 'Salbutamol', '76953 SSA IV', 'Aerosol', 'inmediata', 'verificado_cofepris', '{"Ventolin", "Salbutamol"}', '{"100 mcg", "2 mg", "4 mg"}'),
('insulina-glargina', 'Insulina glargina', '489M2001 SSA IV', 'Solución inyectable', 'inmediata', 'verificado_cofepris', '{"Lantus", "Basaglar"}', '{"100 UI/ml"}'),
('butilhioscina-metamizol', 'Butilhioscina / Metamizol', '46682 SSA IV', 'Grageas', 'inmediata', 'verificado_cofepris', '{"Buscapina Compositum", "Buscapina Compositum N"}', '{"10 mg / 250 mg"}'),
('amoxicilina-clavulanato', 'Amoxicilina / Ácido clavulánico', '219M90 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Amoxiclav", "Clavulin", "Augmentin"}', '{"500 mg / 125 mg", "875 mg / 125 mg"}'),
('telmisartan-hidroclorotiazida', 'Telmisartán / Hidroclorotiazida', '080M2001 SSA IV', 'Tabletas', 'inmediata', 'verificado_cofepris', '{"Micardis Plus"}', '{"80 mg / 12.5 mg", "40 mg / 12.5 mg", "80 mg / 25 mg"}')
on conflict (id) do update set
  denominacion_generica = excluded.denominacion_generica,
  registro_sanitario = excluded.registro_sanitario,
  forma_farmaceutica = excluded.forma_farmaceutica,
  liberacion = excluded.liberacion,
  estado_datos = excluded.estado_datos,
  nombres = excluded.nombres,
  concentraciones = excluded.concentraciones;

-- INSERCIÓN DE RELACIONES N A N (medicamento_principios)
insert into public.medicamento_principios (medicamento_id, principio_activo_id, concentracion) values
-- Monofármacos
('acido-acetilsalicilico', 'acido acetilsalicilico', '500 mg'),
('paracetamol', 'paracetamol', '500 mg'),
('metformina', 'metformina', '850 mg'),
('metformina-lp', 'metformina', '850 mg'),
('losartan', 'losartan', '50 mg'),
('amlodipino', 'amlodipino', '5 mg'),
('atorvastatina', 'atorvastatina', '20 mg'),
('enalapril', 'enalapril', '10 mg'),
('captopril', 'captopril', '25 mg'),
('glibenclamida', 'glibenclamida', '5 mg'),
('levotiroxina', 'levotiroxina', '100 mcg'),
('clopidogrel', 'clopidogrel', '75 mg'),
('warfarina', 'warfarina', '5 mg'),
('bezafibrato', 'bezafibrato', '200 mg'),
('sertralina', 'sertralina', '50 mg'),
('omeprazol', 'omeprazol', '20 mg'),
('metamizol', 'metamizol', '500 mg'),
('butilhioscina', 'butilhioscina', '10 mg'),
('clonixinato-de-lisina', 'clonixinato de lisina', '125 mg'),
('naproxeno', 'naproxeno', '500 mg'),
('ibuprofeno', 'ibuprofeno', '400 mg'),
('ketorolaco', 'ketorolaco', '10 mg'),
('diclofenaco', 'diclofenaco', '100 mg'),
('ciprofloxacino', 'ciprofloxacino', '500 mg'),
('amoxicilina', 'amoxicilina', '500 mg'),
('nitazoxanida', 'nitazoxanida', '500 mg'),
('salbutamol', 'salbutamol', '100 mcg'),
('insulina-glargina', 'insulina glargina', '100 UI/ml'),

-- Compuestos Combinados N a N (Demostración de combinación multidroga)
-- 1. Buscapina Compositum (Butilhioscina + Metamizol)
('butilhioscina-metamizol', 'butilhioscina', '10 mg'),
('butilhioscina-metamizol', 'metamizol', '250 mg'),

-- 2. Amoxiclav / Clavulin (Amoxicilina + Ácido clavulánico)
('amoxicilina-clavulanato', 'amoxicilina', '875 mg'),
('amoxicilina-clavulanato', 'acido clavulanico', '125 mg'),

-- 3. Micardis Plus (Telmisartán + Hidroclorotiazida)
('telmisartan-hidroclorotiazida', 'telmisartan', '80 mg'),
('telmisartan-hidroclorotiazida', 'hidroclorotiazida', '12.5 mg')
on conflict (medicamento_id, principio_activo_id) do update set
  concentracion = excluded.concentracion;

-- INSERCIÓN DE 19 INTERACCIONES Y DUPLICIDADES CURADAS (FUENTES OFICIALES)
insert into public.interacciones_referencia (id, principio_a_id, principio_b_id, texto_fuente, fuente_nombre, fuente_url, fuente_seccion, fecha_consulta, validado) values
('warfarina__acido-acetilsalicilico', 'warfarina', 'acido acetilsalicilico', 'La administración concomitante de warfarina y ácido acetilsalicílico incrementa de forma sinérgica el riesgo de hemorragia gastrointestinal y sistémica debido a la inhibición combinada de la agregación plaquetaria y la síntesis de factores de coagulación dependientes de vitamina K.', 'Etiqueta aprobada por la FDA para Coumadin (Warfarina)', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22warfarin%22', 'Drug Interactions - Antiplatelet Agents and Anticoagulants', '2026-11-17', true),
('warfarina__ibuprofeno', 'warfarina', 'ibuprofeno', 'Los antiinflamatorios no esteroideos (AINE) como el ibuprofeno pueden provocar ulceración gastrointestinal o sangrado y prolongar el tiempo de protrombina. Su combinación con warfarina potencia el riesgo de eventos hemorrágicos graves.', 'Información para prescribir aprobada por la FDA para Warfarina / DailyMed', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22warfarin%22', 'Drug Interactions - Nonsteroidal Anti-inflammatory Drugs', '2026-11-17', true),
('warfarina__naproxeno', 'warfarina', 'naproxeno', 'La coadministración de naproxeno con anticoagulantes orales aumenta el riesgo de sangrado gastrointestinal significativo. Los AINE pueden desplazar a la warfarina de las proteínas plasmáticas e inhiben la función plaquetaria.', 'Información para prescribir de Naprosyn (Naproxeno) - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22naproxen%22', 'Drug Interactions - Anticoagulants', '2026-11-17', true),
('warfarina__ketorolaco', 'warfarina', 'ketorolaco', 'Ketorolaco trometamina está contraindicado en pacientes que reciben anticoagulantes debido a la potente inhibición plaquetaria y el alto riesgo de hemorragia gastrointestinal potencialmente mortal.', 'Monografía oficial y Boxed Warning de Ketorolaco Trometamina - FDA / COFEPRIS', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22ketorolac%22', 'Contraindications and Boxed Warning', '2026-11-17', true),
('clopidogrel__acido-acetilsalicilico', 'clopidogrel', 'acido acetilsalicilico', 'El uso concomitante de clopidogrel y ácido acetilsalicílico produce doble inhibición plaquetaria con mayor riesgo de hemorragia espontánea, particularmente a nivel gastrointestinal, requiriendo vigilancia médica estricta.', 'Monografía de Plavix (Clopidogrel) - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22clopidogrel%22', 'Drug Interactions - Pharmacodynamics', '2026-11-17', true),
('clopidogrel__omeprazol', 'clopidogrel', 'omeprazol', 'Omeprazol es un inhibidor potente de CYP2C19 que disminuye la concentración del metabolito activo de clopidogrel, reduciendo su efecto antiagregante plaquetario y comprometiendo su eficacia protectora cardiovascular.', 'Comunicado de Seguridad de Medicamentos de la FDA / DailyMed', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22omeprazole%22', 'Drug Interactions - CYP2C19 Inhibitors', '2026-11-17', true),
('enalapril__losartan', 'enalapril', 'losartan', 'El bloqueo dual del sistema renina-angiotensina mediante la combinación de un IECA (enalapril) y un ARA-II (losartán) se asocia con un mayor riesgo de hipotensión grave, hiperpotasemia y disfunción renal aguda sin beneficio terapéutico adicional demostrado.', 'Advertencia en recuadro negro de la FDA / Guías Clínicas KDIGO', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22losartan%22', 'Warnings and Precautions - Dual Blockade of the Renin-Angiotensin System', '2026-11-17', true),
('enalapril__ibuprofeno', 'enalapril', 'ibuprofeno', 'Los AINE como ibuprofeno pueden atenuar el efecto antihipertensivo de los inhibidores de la ECA al inhibir las prostaglandinas vasodilatadoras renales, y aumentan el riesgo de deterioro agudo de la función renal e hipercalemia.', 'Monografía de prescripción de Enalapril Maleato - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22enalapril%22', 'Drug Interactions - Non-Steroidal Anti-Inflammatory Agents', '2026-11-17', true),
('losartan__ibuprofeno', 'losartan', 'ibuprofeno', 'La administración conjunta de ibuprofeno y losartán puede reducir la eficacia hipotensora del ARA-II y ocasionar empeoramiento de la función renal, incluyendo posible insuficiencia renal aguda en pacientes deshidratados o con compromiso renal previo.', 'Etiqueta aprobada por la FDA para Cozaar (Losartán) / DailyMed', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22losartan%22', 'Drug Interactions - Nonsteroidal Anti-Inflammatory Drugs', '2026-11-17', true),
('glibenclamida__ciprofloxacino', 'glibenclamida', 'ciprofloxacino', 'Se ha reportado que la coadministración de ciprofloxacino y sulfonilureas orales como glibenclamida potencia la acción hipoglucemiante, resultando en hipoglucemia severa, sintomática y prolongada.', 'Monografía de seguridad de Ciprofloxacino - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22ciprofloxacin%22', 'Warnings and Precautions - Blood Glucose Disturbances', '2026-11-17', true),
('metformina__ciprofloxacino', 'metformina', 'ciprofloxacino', 'Las fluoroquinolonas como ciprofloxacino alteran la homeostasis de la glucosa, incrementando el riesgo de fluctuaciones glucémicas e hipoglucemia cuando se usan junto con agentes antidiabéticos orales como metformina.', 'Alerta de Seguridad de Medicamentos de la FDA sobre Fluoroquinolonas', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22ciprofloxacin%22', 'Drug Interactions - Antidiabetic Agents', '2026-11-17', true),
('ciprofloxacino__warfarina', 'ciprofloxacino', 'warfarina', 'Ciprofloxacino inhibe enzimas del citocromo P450 responsables del aclaramiento de warfarina, prolongando el INR/tiempo de protrombina y aumentando marcadamente el riesgo de episodios hemorrágicos.', 'Información para prescribir de Ciprofloxacino - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22warfarin%22', 'Drug Interactions - Cytochrome P450 Inhibitors', '2026-11-17', true),
('sertralina__acido-acetilsalicilico', 'sertralina', 'acido acetilsalicilico', 'Los inhibidores selectivos de la recaptación de serotonina (ISRS) agotan los depósitos de serotonina en plaquetas. Su combinación con ácido acetilsalicílico u otros agentes antiplaquetarios incrementa sustancialmente el riesgo de hemorragia gastrointestinal alta.', 'Monografía aprobada por la FDA de Zoloft (Sertralina) / DailyMed', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22sertraline%22', 'Warnings and Precautions - Abnormal Bleeding', '2026-11-17', true),
('sertralina__warfarina', 'sertralina', 'warfarina', 'La administración simultánea de sertralina con warfarina puede alterar el efecto anticoagulante e incrementar el tiempo de protrombina, elevando el riesgo de sangrado.', 'Monografía de Sertralina Clorhidrato - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22sertraline%22', 'Drug Interactions - Drugs that Interfere with Hemostasis', '2026-11-17', true),
('ketorolaco__diclofenaco', 'ketorolaco', 'diclofenaco', 'El uso concomitante de ketorolaco con otros antiinflamatorios no esteroideos está contraindicado debido al efecto aditivo sobre la toxicidad gastrointestinal (riesgo extremo de úlceras pépticas, perforación y sangrado) sin beneficio terapéutico añadido.', 'Advertencia en recuadro de la FDA para Ketorolaco / COFEPRIS', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22ketorolac%22', 'Contraindications - Concomitant NSAIDs', '2026-11-17', true),
('ibuprofeno__acido-acetilsalicilico', 'ibuprofeno', 'acido acetilsalicilico', 'El ibuprofeno puede competir e interferir con la acetilación irreversible de la ciclooxigenasa-1 plaquetaria que produce el ácido acetilsalicílico en dosis cardioprotectoras bajas, atenuando su efecto cardioprotector si se administran simultáneamente.', 'Comunicado de Seguridad de la FDA sobre Interacción Ibuprofeno-Aspirina / DailyMed', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22aspirin%22', 'Drug Interactions - Concomitant NSAID Use', '2026-11-17', true),
('levotiroxina__omeprazol', 'levotiroxina', 'omeprazol', 'Omeprazol eleva el pH intragástrico, lo cual puede reducir la absorción gastrointestinal de levotiroxina sódica y provocar una disminución en los niveles séricos de hormona tiroidea.', 'Información para prescribir de Synthroid (Levotiroxina) - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22levothyroxine%22', 'Drug Interactions - Drugs that Affect Thyroid Hormone Absorption', '2026-11-17', true),
('hidroclorotiazida__ibuprofeno', 'hidroclorotiazida', 'ibuprofeno', 'Los AINE como el ibuprofeno reducen los efectos natriuréticos y antihipertensivos de los diuréticos tiazídicos como la hidroclorotiazida, al inhibir la síntesis renal de prostaglandinas.', 'Monografía de Hidroclorotiazida - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22hydrochlorothiazide%22', 'Drug Interactions - Nonsteroidal Anti-Inflammatory Drugs', '2026-11-17', true),
('telmisartan__ibuprofeno', 'telmisartan', 'ibuprofeno', 'La coadministración de telmisartán con AINEs como el ibuprofeno puede atenuar su efecto antihipertensivo y conducir a un deterioro marcado de la función renal, incluyendo insuficiencia renal aguda en pacientes susceptibles.', 'Monografía de Micardis (Telmisartán) - FDA / OpenFDA', 'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22telmisartan%22', 'Drug Interactions - NSAIDs', '2026-11-17', true)
on conflict (id) do update set
  texto_fuente = excluded.texto_fuente,
  fuente_nombre = excluded.fuente_nombre,
  fuente_url = excluded.fuente_url,
  fuente_seccion = excluded.fuente_seccion,
  fecha_consulta = excluded.fecha_consulta,
  validado = excluded.validado;
