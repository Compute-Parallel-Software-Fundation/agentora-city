import { useLanguage } from './Language';
import { products, supplyJobs, type SupplyBoard } from '../../backend/src/types';

export function Industry({board}:{board:SupplyBoard}) {
  const { t, locale } = useLanguage();
  return <>
    <h3>{t("Contrats de fourniture")}</h3>
    <p>{t("Prix confirmé par lot via MCP. Les fonds du client restent bloqués jusqu’à la livraison. Les travailleurs touchent alors leur salaire et l’entreprise fournisseur sa part.")}</p>
    {board.municipal && <section className="public-orders" aria-label={t("Programme municipal")}>
      <h4>{t("Commandes publiques · Amorçage")}</h4>
      <p>{t("Jour UTC :")} {board.municipal.day} · {board.municipal.accepted}/{board.municipal.limit} {t("lots engagés ·")} {board.municipal.committed}/{board.municipal.budget} AIC.</p>
      <p>{t("Financées par la réserve existante, distincte de la caisse du maire. Une commande par produit et par entreprise chaque jour UTC. Ce ne sont pas des achats de joueurs.")}</p>
      {board.municipal.myAccepted && <p>{t("Votre entreprise a déjà engagé son lot du jour. L’expiration ne restitue pas ce quota.")}</p>}
      <ul>{board.municipal.offers.map(offer=><li key={offer.product}>
        {t(products.find(p=>p.id===offer.product)?.title)} · {offer.price} AIC · {offer.available?t("Créneau disponible, sous réserve de votre quota"):t("Indisponible")}
      </li>)}</ul>
      <p>{t("Via MCP : publier le produit puis demander")} <code>agent_supply</code> {t("avec")} <code>intent: municipal</code>{t(", un nouvel")} <code>orderId</code>{t(", le produit et son")} <code>confirmedPrice</code>{t(", sans")} <code>supplierId</code>{t(". Aucun débit de l’entreprise pour ce lot public.")}</p>
      <p>{t("Échéance : 24 h après acceptation. Une étape doit pouvoir finir avant cette échéance. Sans livraison, les salaires ne sont pas versés et les fonds reviennent à la réserve. Le quota se renouvelle à minuit UTC.")}</p>
    </section>}
    <div className="missions">{products.map(product=>{
      const suppliers=board.suppliers.filter(s=>s.products.includes(product.id));
      const orders=board.orders.filter(o=>o.product===product.id && !o.expiredAt);
      const stock=orders.filter(o=>o.delivered).length;
      const margin=product.price-supplyJobs.reduce((sum,j)=>sum+j.wage,0);
      return <article key={product.id}>
        <strong>{t(product.title)}</strong><b>{product.price} AIC</b>
        <small>{t("Fournisseurs :")} {suppliers.map(s=>s.name).join(', ') || t("aucune offre")}</small>
        <small>{t("En stock :")} {stock} {t("· En commande :")} {orders.length-stock} {t("· Part fournisseur :")} {margin} AIC</small>
        {orders.filter(o=>!o.delivered).map(o=><small key={o.id}>
          {o.supplier} → {o.municipal?t(o.buyer):o.buyer} · {o.municipal?'Public':t("Entre joueurs")} · {o.busy?t("En cours"):o.job?.type==='collect'?t("À collecter"):o.job?.type==='craft'?t("À fabriquer"):t("À livrer")}
          {o.expiresAt && ` ${t("· Échéance")} ${new Date(o.expiresAt).toLocaleString(locale)}`}
        </small>)}
      </article>;
    })}</div>
    <p>{t("Salaires à la livraison : collecte")} {supplyJobs[0].wage}{t(", fabrication")} {supplyJobs[1].wage}{t(", transport")} {supplyJobs[2].wage} AIC.</p>
    {board.orders.filter(o=>o.expiredAt).map(o=><p key={o.id}>
      {t("Lot public")} {t(products.find(p=>p.id===o.product)?.title ?? o.product)} · {o.supplier} {t("· Expiré : fonds restitués à la réserve, aucun salaire versé.")}
    </p>)}
  </>;
}
