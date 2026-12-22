"""Offline HR AS4 business-envelope and durable delivery-state simulation.
No HTTP, no signing, no real receipts, no issuing/fiscalizing/forwarding.
Only explicitly marked NACRT-HR documents; all records carry DEMO status.
AS4 profile: https://porezna.gov.hr/fiskalizacija/api/dokumenti/140 (sections 5.9–5.10, annex 1/2).
"""
import hashlib
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from lxml import etree as E
from hr_mps_verify import oib, DOCUMENT, require, VerificationError

SH="http://www.unece.org/cefact/namespaces/StandardBusinessDocumentHeader"
INV="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
CBC="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
CAC="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
SCHEME="iso6523-actorid-upis"
MAX=2_000_000
def q(ns,n):return f"{{{ns}}}{n}"
def sha(b):return hashlib.sha256(b).hexdigest()
def clock():return datetime.now(timezone.utc).isoformat(timespec="seconds")
def one(node,ns,name):
    x=node.findall(q(ns,name));require(len(x)==1,"missing_or_duplicate_"+name);return x[0]
def leaf(node):
    require(len(node)==0 and bool(node.text),"invalid_leaf");return node.text.strip()
def add(p,n,t=None,**attrs):
    x=E.SubElement(p,q(SH,n),**attrs);x.text=t;return x
def parse(raw):
    require(isinstance(raw,bytes) and 0<len(raw)<=MAX,"invalid_xml_size")
    try:
        raw.decode("utf-8")
        x=E.fromstring(raw,E.XMLParser(resolve_entities=False,no_network=True,load_dtd=False,huge_tree=False))
    except (UnicodeError,E.XMLSyntaxError):
        raise VerificationError("invalid_xml") from None
    require(not x.getroottree().docinfo.doctype and x.getroottree().docinfo.encoding.upper()=="UTF-8","unsafe_xml")
    return x
def participant(invoice,party):
    p=one(one(one(invoice,CAC,party),CAC,"Party"),CBC,"EndpointID")
    require(p.get("schemeID")=="9934","unsupported_endpoint_scheme")
    return "9934:"+oib(leaf(p))
def draft(invoice):
    require(invoice.tag==q(INV,"Invoice"),"unsupported_invoice")
    id=leaf(one(invoice,CBC,"ID"))
    require(re.fullmatch(r"NACRT-HR-[a-f0-9]{16}",id) and any("NIJE IZDANI RAČUN" in (n.text or "") for n in invoice.findall(q(CBC,"Note"))),"demo_draft_required")
    a,b=participant(invoice,"AccountingSupplierParty"),participant(invoice,"AccountingCustomerParty")
    require(a!=b,"same_participant")
    return id,a,b
def build_envelope(raw,*,environment,instance_id=None):
    require(environment=="demo","demo_only")
    invoice=parse(raw);id,sender,receiver=draft(invoice)
    instance_id=instance_id or str(uuid.uuid4())
    require(str(uuid.UUID(instance_id))==instance_id,"invalid_instance")
    root=E.Element(q(SH,"StandardBusinessDocument"),nsmap={"sh":SH})
    head=add(root,"StandardBusinessDocumentHeader")
    add(head,"HeaderVersion","1.0")
    add(add(head,"Sender"),"Identifier",sender,Authority=SCHEME)
    add(add(head,"Receiver"),"Identifier",receiver,Authority=SCHEME)
    doc=add(head,"DocumentIdentification")
    add(doc,"Standard",INV);add(doc,"TypeVersion","2.1");add(doc,"InstanceIdentifier",instance_id)
    add(doc,"Type","Invoice");add(doc,"CreationDateAndTime",clock())
    root.append(invoice)
    out=E.tostring(root,encoding="UTF-8",xml_declaration=True)
    require(len(out)<=MAX,"invalid_xml_size")
    return out
def inspect_envelope(raw):
    root=parse(raw);require(root.tag==q(SH,"StandardBusinessDocument"),"invalid_envelope")
    require([x.tag for x in root]==[q(SH,"StandardBusinessDocumentHeader"),q(INV,"Invoice")],"invalid_envelope_children")
    h=one(root,SH,"StandardBusinessDocumentHeader")
    id,a,b=draft(one(root,INV,"Invoice"))
    for name,value in (("Sender",a),("Receiver",b)):
        i=one(one(h,SH,name),SH,"Identifier")
        require(i.get("Authority")==SCHEME and leaf(i)==value,"envelope_participant_mismatch")
    doc=one(h,SH,"DocumentIdentification")
    require(leaf(one(doc,SH,"Standard"))==INV and leaf(one(doc,SH,"TypeVersion"))=="2.1" and leaf(one(doc,SH,"Type"))=="Invoice","document_mismatch")
    instance=leaf(one(doc,SH,"InstanceIdentifier"));require(str(uuid.UUID(instance))==instance,"invalid_instance")
    return {"invoiceId":id,"originalSender":a,"finalRecipient":b,"instanceId":instance,
            "action":"busdox-docid-qns::"+DOCUMENT,"service":"urn:fdc:eracun.hr:poacc:en16931:any",
            "serviceType":"cenbii-procid-ubl","payloadSha256":sha(raw),"submissionAllowed":False}

class DemoLedger:
    """Internal, disposable test database; use only with synthetic data.
    Tenant scoping is enforced in queries, but caller authentication is not implemented.
    """
    def __init__(self,path,*,environment):
        require(environment=="demo","demo_only")
        self.db=sqlite3.connect(path,timeout=5,isolation_level=None)
        self.db.row_factory=sqlite3.Row
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS demo_message (
           tenant TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('out','in')),
           message_id TEXT NOT NULL, invoice_id TEXT NOT NULL, sender TEXT NOT NULL,
           recipient TEXT NOT NULL, digest TEXT NOT NULL, state TEXT NOT NULL, created TEXT NOT NULL,
           PRIMARY KEY(tenant,direction,message_id),
           UNIQUE(tenant,direction,sender,invoice_id)
        );
        CREATE TABLE IF NOT EXISTS demo_audit(
           seq INTEGER PRIMARY KEY, tenant TEXT NOT NULL, direction TEXT NOT NULL,
           message_id TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL
        );
        """)
    def close(self):self.db.close()
    def _tenant(self,t):
        require(isinstance(t,str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,80}",t),"invalid_tenant")
    def get(self,t,d,m):
        self._tenant(t);r=self.db.execute("SELECT * FROM demo_message WHERE tenant=? AND direction=? AND message_id=?",(t,d,m)).fetchone()
        return dict(r) if r else None
    def _audit(self,t,d,m,s):
        self.db.execute("INSERT INTO demo_audit(tenant,direction,message_id,state,at) VALUES(?,?,?,?,?)",(t,d,m,s,clock()))
    def _add(self,t,d,m,raw,own_oib):
        self._tenant(t);p=inspect_envelope(raw);own="9934:"+oib(own_oib)
        require(own==p["originalSender" if d=="out" else "finalRecipient"],"tenant_participant_mismatch")
        require(isinstance(m,str) and re.fullmatch(r"[0-9a-f-]{36}@lnk-demo\.invalid",m),"demo_message_id_required")
        state="queued_demo" if d=="out" else "received_simulated"
        self.db.execute("BEGIN IMMEDIATE")
        try:
            old=self.get(t,d,m)
            if old:
                require(old["digest"]==p["payloadSha256"],"duplicate_message_payload_mismatch")
                self.db.commit();return old
            try:
                self.db.execute("INSERT INTO demo_message VALUES(?,?,?,?,?,?,?,?,?)",(t,d,m,p["invoiceId"],p["originalSender"],p["finalRecipient"],p["payloadSha256"],state,clock()))
            except sqlite3.IntegrityError:
                raise VerificationError("duplicate_invoice_id") from None
            self._audit(t,d,m,state);self.db.commit()
        except BaseException:self.db.rollback();raise
        return self.get(t,d,m)
    def queue(self,t,raw,own_oib,*,message_id=None):
        return self._add(t,"out",message_id or str(uuid.uuid4())+"@lnk-demo.invalid",raw,own_oib)
    def receive_simulated(self,t,raw,own_oib,message_id):return self._add(t,"in",message_id,raw,own_oib)
    def _transition(self,t,m,allowed,state,expected_digest=None):
        self._tenant(t);self.db.execute("BEGIN IMMEDIATE")
        try:
            row=self.get(t,"out",m);require(row is not None,"message_not_found")
            if expected_digest is not None:require(row["digest"]==expected_digest,"receipt_digest_mismatch")
            if row["state"]==state and expected_digest is not None:self.db.commit();return row
            require(row["state"] in allowed,"invalid_transition")
            self.db.execute("UPDATE demo_message SET state=? WHERE tenant=? AND direction='out' AND message_id=?",(state,t,m))
            self._audit(t,"out",m,state);self.db.commit()
        except BaseException:self.db.rollback();raise
        return self.get(t,"out",m)
    def claim(self,t,m):return self._transition(t,m,["queued_demo"],"inflight_demo")
    def timeout(self,t,m):return self._transition(t,m,["inflight_demo"],"unknown_demo")
    def receipt_simulated(self,t,m,digest,outcome):
        require(outcome in ("receipt","error"),"invalid_receipt")
        require(isinstance(digest,str) and re.fullmatch(r"[a-f0-9]{64}",digest),"invalid_digest")
        # No retry of unknown records; a matching simulated receipt may reconcile them.
        return self._transition(t,m,["inflight_demo","unknown_demo"],"receipt_simulated" if outcome=="receipt" else "rejected_simulated",digest)
