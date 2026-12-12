// Copie du bouclier anti-suivi de Vmail Plus v4 (EXTENSIONS/vmailplus/shield.js, commit 3355596 du 11/12/2026), meme auteur.
// Sert au panneau Mails de l appli (src/29-mails.js) : images espions retirees et liens de suivi deballes AVANT tout affichage.
// A recopier tel quel quand le catalogue de Vmail Plus evolue (aucune modification locale).
// Vmail Plus v4 — Bouclier anti-suivi (module pur, partage entre Gmail et tests/shield_test.js).
// Une seule source de verite pour :
//  1) le catalogue de 300+ domaines et motifs de pixels espions (genere aussi rules_trackers.json via tests/make_trackers.mjs),
//  2) la classification des images avant chargement reseau (connu, CNAME, 1x1/0x0, cache CSS, suspect, mode strict),
//  3) l'extraction des URL CSS background-image / image-set,
//  4) la detection et le deballage des liens de suivi de clics (Mailtrack, HubSpot, SendGrid, etc.).
(() => {
  'use strict';

  // Catalogue des services connus : [nom, [motifs urlFilter DNR / sous-chaines de domaine ou chemin], [regex supplementaires]].
  // Chaque entree de `dnr` sert a la fois au matching JS (insensible a la casse) et a la generation de rules_trackers.json.
  // Regle : motifs suffisamment specifiques (domaine + '/' ou chemin distinct) pour 0 faux positif sur des images legitimes.
  const SERVICES = [
    // --- Extensions de suivi Gmail / individuels (priorite absolue) ---
    ['Vmail Plus', ['t.email36.com/p/', 'api.i-call.me/track.php']],
    ['BoursoBank', ['m.bour.so/p.png?', 'm.bour.so/p.gif?']],
    ['Mailtrack', ['mailtrack.io/', 'mltrk.io/', 'mailsuite.com/trace/', 'mailsuite.com/track/', '/trace/mail/']],
    ['Streak', ['mailfoogae.appspot.com/', 's.streak.com/', 'streak.com/o/']],
    ['Yesware', ['t.yesware.com/', 'app.yesware.com/t/', 'yesware.com/t/', 'yesware.com/track/']],
    ['Mixmax', ['email.mixmax.com/', 'track.mixmax.com/', 'mixmax.com/api/track/', 'mixmax.com/e/']],
    ['Superhuman', ['r.superhuman.com/', 'superhuman.com/pixel/', 'sprmn.io/']],
    ['Boomerang', ['boomeranggmail.com/track/', 'b4g.io/', 'b4g.co/']],
    ['Gmass', ['gmtrack.net/', 'open.gmass.co/', 'gmass.co/track/', 'gmass.us/track/']],
    ['Gmelius', ['trk.gmelius.io/', 'gmelius.io/o/', 'gmelius.com/track/']],
    ['Right Inbox', ['t.rightinbox.com/', 'rightinbox.com/track/']],
    ['Mailbutler', ['bowtie.mailbutler.io/', 'tracking.mailbutler.io/', 'mailbutler.io/tracking/']],
    ['Bananatag', ['bl-1.com/', 'bananatag.com/track/', 't.bananatag.com/']],
    ['Cirrus Insight', ['tracking.cirrusinsight.com/', 'cirrusinsight.com/track/']],
    ['Polymail', ['share.polymail.io/', 'polymail.io/v1/t/']],
    ['Newton', ['tr.cloudmagic.com/', 't.newtonhq.com/']],
    ['Spike', ['t.spikenow.com/', 'spikenow.com/track/']],
    ['Front', ['t.frontapp.com/', 'frontapp.com/track/']],
    ['GetNotify', ['getnotify.com/']],
    ['ReadNotify', ['readnotify.com/']],
    ['DidTheyReadIt', ['didtheyreadit.com/']],
    ['YAMM', ['yamm-track.appspot.com/']],
    ['Mailmeteor', ['t.mailmeteor.com/', 'mailmeteor.com/track/', 'mergo.app/track/']],
    ['Snov.io', ['tr.snov.io/', 't.snov.io/', 'snovio.com/track/']],
    ['Hunter.io', ['t.hunter.io/', 'hunter.io/track/']],
    ['ContactMonkey', ['cm-track.com/', 'contactmonkey.com/api/v1/tracker']],
    ['Docsify', ['docsify.net/track/', 't.docsify.net/']],
    ['Ebsta', ['ebsta.com/track/', 't.ebsta.com/']],
    ['Veloxy', ['veloxy.io/track/']],
    ['Groove', ['grooveapp.com/track/', 't.grooveapp.com/']],
    ['SaneBox', ['sanebox.com/track/']],
    ['Nylas', ['nylas.com/open/', 't.nylas.com/']],
    ['CloudHQ', ['cloudhq.net/mail_track/', 'cloudhq.io/mail_track/']],
    ['MailTag', ['mailtag.io/track/', 't.mailtag.io/']],
    ['EmailAnalytics', ['emailanalytics.com/track/']],
    ['SalesHandy', ['saleshandy.com/track/', 't.saleshandy.com/', 'shndy.com/']],
    ['ToutApp', ['go.toutapp.com/', 'toutapp.com/track/']],
    ['PersistIQ', ['persistiq.com/track/']],
    ['QuickMail', ['quickmail.io/track/']],
    ['Mailshake', ['mailshake.com/track/', 't.mailshake.com/']],
    ['Klenty', ['klenty.com/track/', 't.klenty.com/']],
    ['Autoklose', ['autoklose.com/track/']],
    ['FollowUp.cc', ['followup.cc/track/']],

    // --- CRM & Sales Engagement ---
    ['HubSpot', ['hubspotemail.net/', 'hs-sales-engine', 'hs-analytics.net/', 'hubspotlinks.com/', 'hubspotlinksfree.com/', 't.sidekickopen', 't.hsms', 'track.hubspot.com/', '/e2t/o/', '/e3t/o/', '/e2t/to/', '/e3t/to/']],
    ['Salesforce', ['sfdc.co/', 'iq.salesforce.com/', 'exacttarget.com/open.aspx', 'sfmc-content.com/track', 'marketingcloudapis.com/track', 'go.pardot.com/r/', 'pardot.com/r/']],
    ['Salesloft', ['t.salesloft.com/', 'salesloftlinks.com/', 'sl-trk.com/', 'salesloft.com/email_trackers/']],
    ['Outreach', ['t.outreach.io/', 'outrch.com/', 'outreach.io/track/', 'app1a.outreach.io/api/mailings/opened']],
    ['Apollo', ['t.apollo.io/', 'apollolinks.com/', 'links.apollo.io/', 'apollo.io/api/v1/emailer_messages/open']],
    ['Pipedrive', ['t.pipedrive.com/', 'pipedrive.email/open/', 'pipedrive.com/email_tracking/']],
    ['Zoho', ['zcsend.net/', 'maillist-manage.com/ua/open', 'maillist-manage.eu/ua/open', 'zohocampaigns.com/ua/open', 'campaigns.zoho.com/open']],
    ['Close', ['close.io/track/', 'close.com/track/', 't.close.com/']],
    ['Freshsales', ['freshsales.io/track/', 't.freshsales.io/', 'freshworks.com/email_tracking/']],
    ['Copper', ['copper.com/track/', 'prosperworks.com/track/']],
    ['Monday', ['monday.com/email_tracking/']],
    ['Lemlist', ['lemlist.com/api/track/', 't.lemlist.com/', 'lemlist-tracking']],
    ['Instantly', ['instantly.ai/track/', 't.instantly.ai/']],
    ['Smartlead', ['smartlead.ai/track/', 't.smartlead.ai/']],
    ['Woodpecker', ['woodpecker.co/track/', 't.woodpecker.co/']],
    ['Reply.io', ['reply.io/track/', 'replyapp.io/track/', 't.reply.io/']],
    ['Zendesk', ['zendesk.com/agent/track/', 't.zendesk.com/']],
    ['HelpScout', ['helpscout.net/track/']],
    ['Drift', ['drift.com/track/', 't.drift.com/']],
    ['Crisp', ['crisp.chat/track/']],
    ['Gorgias', ['gorgias.com/track/']],

    // --- ESP / Marketing / Newsletters ---
    ['SendGrid', ['sendgrid.net/wf/open', 'sendgrid.net/ls/click', '.ct.sendgrid.net/', '/wf/open?']],
    ['Mailchimp', ['list-manage.com/track/open', 'list-manage.com/track/click', 'mcusercontent.com/track/', 'mandrillapp.com/track/open', 'mandrillapp.com/track/click', 'mcsv.net/track/']],
    ['Brevo', ['sibautomation.com/', 'sendibt2.com/', 'sendibt3.com/', 'r.mailin.fr/', 'sibmail.com/tr/', 'sendinblue.com/tr/', 'brevo.com/tr/']],
    ['Klaviyo', ['trk.klclick', 'klclick.com/', 'klclick1.com/', 'klclick2.com/', 'klclick3.com/', 'kmail-lists.com/t/']],
    ['Mailgun', ['mailgun.org/o/', 'mailgun.net/o/', 'mailgun.com/o/', 'email.mg.']],
    ['Amazon SES', ['awstrack.me/', 'r.awstrack.me/', 'amazonses.com/track/']],
    ['Postmark', ['pstmrk.it/', 'ea.pstmrk.it/', 'postmarkapp.com/open/']],
    ['Marketo', ['mktoresp.com/', 'mktoweb.com/trk', 'marketo.com/trk']],
    ['Constant Contact', ['rs6.net/on.jsp', 'rs6.net/tn.jsp', 'r20.rs6.net/on.jsp']],
    ['Campaign Monitor', ['cmail19.com/t/', 'cmail20.com/t/', 'cmail21.com/t/', 'createsend1.com/t/', 'createsend.com/t/', '/t/t-o-', '/t/r-o-', '/t/j-o-', '/t/d-o-']],
    ['ActiveCampaign', ['actcmp.net/', 'emlnk1.com/', 'acemlna.com/', 'acemlnb.com/', 'acemlnc.com/', 'activehosted.com/lt.php']],
    ['MailerLite', ['ml-mailer.com/', 'clicks.mlsend.com/', 'mlsend.com/link/', 'mailerlite.com/track/']],
    ['ConvertKit', ['convertkit-mail.com/o/', 'convertkit-mail2.com/o/', 'convertkit-mail3.com/o/', 'convertkit-mail4.com/o/', 'ck.page/o/']],
    ['Intercom', ['intercom-mail.com/via/', 'intercom-clicks.com/', 'via.intercom.io/', 'intercom.io/email_open']],
    ['Customer.io', ['e.customeriomail.com/e/o/', 'customeriomail.com/e/o/', 'customer.io/e/o/']],
    ['Braze', ['braze.com/uni/ss/', 'braze.eu/uni/ss/', 'ablink.', 'appboy.com/track/']],
    ['SparkPost', ['sparkpostmail.com/q/', 'spgo.io/']],
    ['Iterable', ['links.iterable.com/e/eo', 'iterable.com/e/eo']],
    ['Drip', ['getdrip.com/deliveries/', 't.dripemail2.com/']],
    ['GetResponse', ['getresponse.com/open.html', 'app.getresponse.com/open']],
    ['AWeber', ['openrate.aweber.com/', 'clicks.aweber.com/']],
    ['Omnisend', ['omnisendlink.com/', 'omnisend.com/track/']],
    ['Beehiiv', ['link.mail.beehiiv.com/', 'beehiiv.com/track/']],
    ['Substack', ['substack.com/o/', 'email.mg2.substack.com/o/']],
    ['Mailjet', ['mjt.lu/oo/', 'mailjet.com/oo/']],
    ['SendPulse', ['sendpulse.com/open/', 'stat-pulse.com/']],
    ['Benchmark', ['bmetrack.com/']],
    ['Dotdigital', ['dmtrk.net/']],
    ['Emarsys', ['emarsys.net/u/nrd.php']],
    ['Sailthru', ['link.sailthru.com/img/', 'link.sailthru.com/']],
    ['Selligent', ['selligent.com/optiext/']],
    ['Eloqua', ['eloqua.com/e/FooterImages/', 'en25.com/e/FooterImages/']],
    ['Responsys', ['responsys.net/pub/as']],
    ['Return Path', ['pixel.app.returnpath.net/', 'returnpath.net/pixel']],
    ['Litmus', ['emltrk.com/']],
    ['Everest', ['everestengagement.com/', '250ok.com/']],
    ['CheetahMail', ['cheetahmail.com/cgi-bin/']],
    ['BlueHornet', ['bluehornet.com/phase2/']],
    ['VerticalResponse', ['vresp.com/pixel/']],
    ['iContact', ['icontact.com/icp/']],
    ['Emma', ['e2ma.net/track/']],
    ['Silverpop', ['mkt912.com/open/', 'silverpop.com/open/']],
    ['Adobe Campaign', ['demdex.net/event']],

    // --- Plateformes mailing Israel (tres frequentes chez nos utilisateurs!) ---
    ['Smoove', ['smoove.io/track/', 'vp4.me/track/', 'track.smoove.io/', 'smoove.io/open/']],
    ['ActiveTrail', ['activetrail.com/open/', 'activetrail.biz/open/', 't.activetrail.com/', 't.activetrail.biz/', 'activetrail.com/t/']],
    ['Responder', ['responder.co.il/open/', 'ravmesser.co.il/open/', 'track.responder.co.il/', 'responder.co.il/t/']],
    ['Inwise', ['inwise.com/track/', 'inwise.com/open/', 't.inwise.com/']],
    ['Pulseem', ['pulseem.com/open/', 'pulseem.co.il/open/', 'pulseem.com/track/', 'pulseem.co.il/track/']],
    ['VIPlus', ['viplus.com/open/', 'viplus.com/track/', 't.viplus.com/']],

    // --- Grandes plateformes (pixels d'ouverture) ---
    ['LinkedIn', ['linkedin.com/emimp/', 'licdn.com/e/']],
    ['Facebook', ['facebook.com/email_open_log_pic.php', 'facebookmail.com/email_open']],
    ['X / Twitter', ['twitter.com/i/jot/', 'x.com/i/jot/']],
    ['Shopify', ['shopifyemail.com/track/', 'shopify.com/email_open']],
    ['Wix', ['shoutout.wix.com/so/open/', 'wix.com/email_open']],
    ['Squarespace', ['squarespace.com/campaigns/track/']],
    ['Medium', ['medium.com/_/stat?']],
    ['Quora', ['quora.com/qemail/mark_read']],
    ['Pinterest', ['pinterest.com/email/open/']],
    ['Reddit', ['redditmail.com/o/']],
    ['Airbnb', ['airbnb.com/tracking/pixel']],
    ['Uber', ['uber.com/email/open']],
    ['PayPal', ['t.paypal.com/ts?']],
    ['DocuSign', ['docusign.net/track/']],
    ['Calendly', ['calendly.com/email_open']],
    ['Eventbrite', ['eventbrite.com/track/']],
    ['Stripe', ['stripe.com/email/open']],
    ['Zoom', ['zoom.us/email/open']],
    ['Notion', ['notion.so/email_open']],
    ['Atlassian', ['atlassian.com/email/open', 'atlassian.net/email/open']],
    ['Slack', ['slack.com/email_open']],
    ['Dropbox', ['dropbox.com/l/open']],
    ['Canva', ['canva.com/email/open']],
    ['Figma', ['figma.com/email_open']],
    ['Booking', ['booking.com/email_open']],
    ['eBay', ['ebay.com/e/o/']],
    ['AliExpress', ['aliexpress.com/email_open']],
    ['Temu', ['temu.com/email_open']],
  ];

  // Motifs generiques CNAME / chemins de pixels sur domaines prives d'entreprises.
  // Volontairement precis pour eviter tout faux positif sur des logos ou photos.
  const CNAME_PATH_PATTERNS = [
    /\/trace\/mail\//i,
    /\/wf\/open(?:[/?#]|$)/i,
    /\/e[23]t\/(?:t)?o\//i,
    /\/o\/eJ[A-Za-z0-9_-]{12,}/,
    /\/track\/open(?:[/?#.]|$)/i,
    /\/api\/track(?:\/|\?)/i,
    /\/email_open(?:_log_pic)?(?:\.php|\.gif|\.png|[/?#]|$)/i,
    /\/(?:open|pixel|beacon|spacer_track|trk|track_open)\.(?:gif|png|php)(?:\?|$)/i,
    /\/open\.aspx(?:\?|$)/i,
    /\/mark_read(?:\?|$)/i,
    /\/openrate\b/i,
    /\/mail_track\//i,
    /\/t\/[trjd]-o-[a-z0-9]{6,}/i,
    /[?&](?:open_track|track_open|pixel_id|email_track_id)=/i,
  ];

  // Motifs de chemins CNAME egalement bloques directement au niveau reseau DNR (urlFilter).
  const DNR_CNAME_PATHS = [
    '/trace/mail/',
    '/wf/open?',
    '/e2t/o/',
    '/e3t/o/',
    '/track/open',
    '/email_open_log_pic.php',
    '/open.gif?',
    '/pixel.gif?',
    '/beacon.gif?',
    '/mail_track/',
    '/qemail/mark_read',
  ];

  // Precompilation pour matching ultra-rapide (<0.1ms par image), separe en motifs de chemin ('/') et de domaine.
  const FLAT_PATTERNS = [];
  for (const [service, list] of SERVICES) {
    for (const pat of list) {
      const low = pat.toLowerCase();
      FLAT_PATTERNS.push({ service, pat: low, isPath: low.startsWith('/') });
    }
  }

  // Ressources propres a Gmail ou avatars Google : JAMAIS considerees comme pixels espions.
  // ATTENTION : lh3.googleusercontent.com/proxy/ ou /meips/ ne sont PAS des avatars (contournement reproduit par /brain) !
  const GMAIL_SAFE_RE = /^(?:https?:)?\/\/(?:ssl|www)\.gstatic\.com\/ui\/|^(?:https?:)?\/\/lh\d\.googleusercontent\.com\/(?!proxy\/|meips\/)|^(?:https?:)?\/\/mail\.google\.com\/mail\/u\//i;

  // Proxy d'images Gmail : ci3..ci9 ou lh3..lh9.googleusercontent.com/meips/... ou /proxy/...
  const GMAIL_PROXY_RE = /^https?:\/\/(?:ci\d*|lh\d*)\.googleusercontent\.com\/(?:meips|proxy)\//i;

  // Extensions d'images normales (pour distinguer un vrai fichier image d'un endpoint de tracking sans extension)
  const NORMAL_IMG_EXT_RE = /\.(?:jpe?g|png|webp|svg|avif|bmp|ico)(?:$|[?#])/i;
  // Chemins suspects pour une image sans dimensions et sans alt
  const SUSPICIOUS_URL_RE = /(?:\/(?:o|p|t|tr|trk|track|open|pixel|beacon|stat|img_track|read|log|ping|imp|emimp|view)\/[a-zA-Z0-9._-]{10,}|(?:\.php|\.aspx|\.jsp|\.cgi)\?|[?&](?:uid|eid|mid|cid|tid|rid|token|hash|sig|id)=[a-zA-Z0-9._-]{12,})/i;
  // 3.2.27 (/brain) : pixel maison court (/p.png, /px.gif, /o.png, /t.gif, /tr.png) avec jeton d'identifiant entier,
  // evalue uniquement en etape 3 (sans dimensions normales ni alt) pour 0 faux positif sur les vraies illustrations.
  const SHORT_PIXEL_PATH_RE = /(?:^|\/)(?:p|px|o|t|tr)\.(?:gif|png)$/i;
  const SHORT_PIXEL_PARAMS = new Set(['id', 'uid', 'eid', 'mid', 'cid', 'tid', 'rid', 'token', 'hash', 'sig']);
  const SHORT_PIXEL_VAL_RE = /^(?=[A-Za-z0-9._-]{8,}$)(?:.*[A-Za-z_-].*|[0-9]{12,})$/;
  function isShortPixelUrl(url) {
    try {
      const u = new URL(url);
      if (!SHORT_PIXEL_PATH_RE.test(u.pathname)) return false;
      for (const [k, v] of u.searchParams.entries()) {
        if (SHORT_PIXEL_PARAMS.has(k.toLowerCase()) && SHORT_PIXEL_VAL_RE.test(v)) return true;
      }
    } catch (e) {}
    return false;
  }

  // Extrait l'URL d'origine apres le '#' d'une URL proxy Gmail (meips / proxy), sinon rend l'URL telle quelle.
  // Ne decode le fragment QUE s'il est entierement encode (%3A%2F%2F) : ne jamais transformer un %26/%3F interne en vrai separateur !
  function originOfUrl(rawUrl) {
    const src = String(rawUrl || '').trim();
    if (!src) return '';
    const at = src.indexOf('#');
    if (at >= 0) {
      let origin = src.slice(at + 1);
      if (/^https?%3A%2F%2F/i.test(origin)) {
        try { origin = decodeURIComponent(origin); } catch (e) { /* garde brut */ }
      }
      if (/^https?:\/\//i.test(origin)) return origin;
    }
    return src;
  }

  // Retire le #fragment pour obtenir l'URL exacte que Chrome envoie au proxy (et que DNR session allow doit cibler).
  function stripHash(rawUrl) {
    const s = String(rawUrl || '').trim();
    const at = s.indexOf('#');
    return at >= 0 ? s.slice(0, at) : s;
  }

  function isGmailProxy(rawUrl) {
    return GMAIL_PROXY_RE.test(String(rawUrl || '').trim());
  }

  function isGmailSafeResource(url) {
    return GMAIL_SAFE_RE.test(String(url || '').trim());
  }

  function hostOf(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
  }

  // Cherche dans le catalogue connu (sur host+pathname, jamais dans une query arbitraire), puis dans les motifs CNAME.
  function matchTrackerUrl(url) {
    const u = String(url || '').trim();
    if (!u || isGmailSafeResource(u)) return null;
    let hostPath = '';
    let pathSearch = '';
    try {
      const parsed = new URL(u);
      hostPath = (parsed.hostname + parsed.pathname).toLowerCase();
      pathSearch = parsed.pathname + parsed.search;
    } catch (e) {
      hostPath = u.split(/[?#]/)[0].toLowerCase();
      pathSearch = u;
    }
    const lowPathSearch = pathSearch.toLowerCase();
    for (let i = 0; i < FLAT_PATTERNS.length; i++) {
      const f = FLAT_PATTERNS[i];
      if (f.isPath) {
        if (lowPathSearch.includes(f.pat)) return { service: f.service, reason: 'known' };
      } else {
        // Ancre sur debut de domaine ou sous-domaine ('.') ou '/' de host+pathname, jamais dans un parametre query
        const target = f.pat.includes('?') ? (hostPath + lowPathSearch.slice(lowPathSearch.indexOf('?'))) : hostPath;
        const idx = target.indexOf(f.pat);
        if (idx >= 0 && (idx === 0 || target[idx - 1] === '.' || f.pat.startsWith('.'))) {
          return { service: f.service, reason: 'known' };
        }
      }
    }
    for (let i = 0; i < CNAME_PATH_PATTERNS.length; i++) {
      if (CNAME_PATH_PATTERNS[i].test(pathSearch)) {
        return { service: '', reason: 'cname' };
      }
    }
    return null;
  }

  // Analyse une valeur CSS/HTML de dimension ("1", "1px", "0", "0.5px") -> nombre ou null.
  function parsePx(val) {
    if (val === null || val === undefined || val === '') return null;
    const m = String(val).trim().match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/i);
    return m ? Number(m[1]) : null;
  }

  // Lit la declaration GAGNANTE d'une propriete CSS inline (derniere declaration, avec precedence !important).
  function styleProp(styleText, prop) {
    if (!styleText) return '';
    const re = new RegExp('(?:^|;)\\s*' + prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*([^;]+)', 'gi');
    let normal = '';
    let imp = '';
    let m;
    while ((m = re.exec(String(styleText))) !== null) {
      const raw = m[1].trim();
      if (/!important\s*$/i.test(raw)) imp = raw.replace(/!important\s*$/i, '').trim();
      else normal = raw;
    }
    return imp || normal;
  }

  // Detecte si les attributs ou styles rendent l'image invisible / 0x0 / 1x1 AVANT tout chargement reseau.
  function detectHiddenOrTiny(info) {
    const st = String(info.style || '');
    const disp = styleProp(st, 'display').toLowerCase();
    const vis = styleProp(st, 'visibility').toLowerCase();
    const op = styleProp(st, 'opacity');
    const maxH = parsePx(styleProp(st, 'max-height'));
    const maxW = parsePx(styleProp(st, 'max-width'));
    if (disp === 'none' || vis === 'hidden' || vis === 'collapse') return 'hidden';
    if (op !== '' && Number(op) === 0) return 'hidden';
    if ((maxH !== null && maxH <= 1) || (maxW !== null && maxW <= 1)) return 'hidden';
    if (info.parentHidden) return 'hidden';

    const wAttr = parsePx(info.widthAttr);
    const hAttr = parsePx(info.heightAttr);
    const wCss = parsePx(styleProp(st, 'width'));
    const hCss = parsePx(styleProp(st, 'height'));
    const w = wCss !== null ? wCss : wAttr;
    const h = hCss !== null ? hCss : hAttr;

    // 0x0, 1x1, 0xN, Nx0, 1xN (ou N <= 2) : pixel espion classique
    if ((w !== null && w <= 1 && (h === null || h <= 2)) || (h !== null && h <= 1 && (w === null || w <= 2))) {
      return 'tiny';
    }
    if (w !== null && w === 0) return 'tiny';
    if (h !== null && h === 0) return 'tiny';

    // Si deja chargee en cache (ex: hors proxy), verifier les dimensions reelles
    if (info.naturalWidth > 0 && info.naturalWidth <= 1 && info.naturalHeight > 0 && info.naturalHeight <= 1) {
      return 'tiny';
    }
    return '';
  }

  // Verifie si un expediteur (email) est dans la liste blanche de l'utilisateur (adresse exacte ou @domaine).
  function isSenderTrusted(senderEmail, allowList) {
    if (!senderEmail || !Array.isArray(allowList) || !allowList.length) return false;
    const em = String(senderEmail).trim().toLowerCase();
    const at = em.indexOf('@');
    const dom = at >= 0 ? em.slice(at) : '';
    return allowList.some((entry) => {
      const e = String(entry || '').trim().toLowerCase();
      if (!e) return false;
      return e === em || (e.startsWith('@') && dom === e) || (dom && '@' + e === dom);
    });
  }

  // Classification complete d'une image AVANT chargement reseau.
  // Retourne { block, reason, service, origin, cleanUrl }.
  function classifyImage(info) {
    const src = String((info && info.src) || '').trim();
    const origin = String((info && info.origin) || originOfUrl(src)).trim();
    const cleanUrl = stripHash(src);
    if (!src || /^data:|^blob:|^cid:/i.test(src)) {
      return { block: false, reason: 'safe', service: '', origin, cleanUrl };
    }
    if (info && info.inGmailUi) {
      return { block: false, reason: 'safe', service: '', origin, cleanUrl };
    }
    if (isGmailSafeResource(src) || isGmailSafeResource(origin)) {
      return { block: false, reason: 'safe', service: '', origin, cleanUrl };
    }

    // 1. Catalogue connu + motifs CNAME (prioritaire sur tout, meme si expediteur connu, sauf override explicite)
    const hit = matchTrackerUrl(origin) || (origin !== src ? matchTrackerUrl(src) : null);
    if (hit) {
      if (info && info.senderTrusted && !info.blockTrustedTrackers) {
        return { block: false, reason: 'trusted', service: hit.service, origin, cleanUrl };
      }
      return { block: true, reason: hit.reason, service: hit.service, origin, cleanUrl };
    }

    // 2. Pixel invisible / 0x0 / 1x1 / display:none / opacity:0 / background-image 1x1
    const geom = detectHiddenOrTiny(info || {});
    if (geom) {
      if (info && info.senderTrusted && !info.blockTrustedTrackers) {
        return { block: false, reason: 'trusted', service: '', origin, cleanUrl };
      }
      return { block: true, reason: geom, service: '', origin, cleanUrl };
    }

    // 3. CSS background-image sans dimension normale et URL suspecte, ou <img> sans dimensions avec URL suspecte
    const st = String((info && info.style) || '');
    const w = parsePx(styleProp(st, 'width')) ?? parsePx(info && info.widthAttr);
    const h = parsePx(styleProp(st, 'height')) ?? parsePx(info && info.heightAttr);
    const hasNormalDims = (w !== null && w >= 16) || (h !== null && h >= 16);
    const alt = String((info && info.alt) || '').trim();
    if (!hasNormalDims && !alt && ((!NORMAL_IMG_EXT_RE.test(origin) && SUSPICIOUS_URL_RE.test(origin)) || isShortPixelUrl(origin))) {
      if (!(info && info.senderTrusted)) {
        return { block: true, reason: 'suspicious', service: '', origin, cleanUrl };
      }
    }

    // 4. Mode strict (optionnel) : retient toutes les images externes proxifiees sauf expediteur approuve
    if (info && info.strictMode && !info.senderTrusted && (isGmailProxy(src) || /^https?:\/\//i.test(origin))) {
      return { block: true, reason: 'strict', service: '', origin, cleanUrl };
    }

    return { block: false, reason: 'safe', service: '', origin, cleanUrl };
  }

  // Extrait les URL de background / background-image (url(...) et image-set("..." / url(...))), sans toucher mask-image ni autres proprietes.
  function extractBgUrls(styleText) {
    const out = [];
    if (!styleText || !/background/i.test(styleText)) return out;
    const bgVal = [styleProp(styleText, 'background'), styleProp(styleText, 'background-image')].filter(Boolean).join(' ');
    if (!bgVal) return out;
    const seen = new Set();
    const add = (u) => {
      const s = String(u || '').trim();
      if (s && !/^data:|^blob:/i.test(s) && !seen.has(s)) { seen.add(s); out.push(s); }
    };
    const reUrl = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/gi;
    let m;
    while ((m = reUrl.exec(bgVal)) !== null) add(m[1] || m[2] || m[3]);
    // image-set("https://..." 1x, 'https://...' 2x) sans url()
    const reSet = /image-set\(([^)]+)\)/gi;
    while ((m = reSet.exec(bgVal)) !== null) {
      const reStr = /(?:"(https?:\/\/[^"]+)"|'(https?:\/\/[^']+)')/gi;
      let sm;
      while ((sm = reStr.exec(m[1])) !== null) add(sm[1] || sm[2]);
    }
    return out;
  }

  // --- Couche 3 : Anti-suivi des LIENS (clics) ---
  const TRACKED_LINK_SERVICES = [
    [/^(?:[^/]+\.)?mailtrack\.io\/trace\/link|^(?:[^/]+\.)?mltrk\.io\/link|^(?:[^/]+\.)?mailsuite\.com\/trace\/link/i, 'Mailtrack'],
    [/^(?:[^/]+\.)?hubspotlinks(?:free)?\.com\/|\/e[23]t\/c\/|^(?:[^/]+\.)?hs-sales-engine/i, 'HubSpot'],
    [/\.ct\.sendgrid\.net\/|^(?:[^/]+\.)?sendgrid\.net\/ls\/click/i, 'SendGrid'],
    [/^(?:[^/]+\.)?list-manage\.com\/track\/click|^(?:[^/]+\.)?mandrillapp\.com\/track\/click/i, 'Mailchimp'],
    [/^(?:[^/]+\.)?sendibt[23]\.com\/|^(?:[^/]+\.)?r\.mailin\.fr\/|^(?:[^/]+\.)?sibautomation\.com\//i, 'Brevo'],
    [/^(?:[^/]+\.)?klclick\d*\.com\//i, 'Klaviyo'],
    [/^(?:[^/]+\.)?awstrack\.me\/L0\//i, 'Amazon SES'],
    [/^(?:[^/]+\.)?pstmrk\.it\//i, 'Postmark'],
    [/^t\.yesware\.com\/tt\//i, 'Yesware'],
    [/^(?:email\.)?mixmax\.com\/(?:api\/track|e\/)/i, 'Mixmax'],
    [/^(?:t\.)?salesloft\.com\/|^(?:[^/]+\.)?salesloftlinks\.com\//i, 'Salesloft'],
    [/^(?:[^/]+\.)?outrch\.com\/|^links\.apollo\.io\//i, 'Outreach/Apollo'],
    [/^(?:[^/]+\.)?intercom-clicks\.com\//i, 'Intercom'],
    [/^clicks\.mlsend\.com\//i, 'MailerLite'],
    [/^(?:[^/]+\.)?emlnk1\.com\/|^(?:[^/]+\.)?acemln[abc]\.com\//i, 'ActiveCampaign'],
    [/^link\.mail\.beehiiv\.com\//i, 'Beehiiv'],
    [/^t\.activetrail\.(?:com|biz)\/|^(?:[^/]+\.)?activetrail\.(?:com|biz)\/t\//i, 'ActiveTrail'],
    [/^(?:[^/]+\.)?smoove\.io\/track\/|^(?:[^/]+\.)?vp4\.me\//i, 'Smoove'],
    [/^(?:[^/]+\.)?responder\.co\.il\/t\/|^(?:[^/]+\.)?ravmesser\.co\.il\/t\//i, 'Responder'],
    [/^(?:[^/]+\.)?pulseem\.co(?:m|\.il)\/track\//i, 'Pulseem'],
    [/^(?:[^/]+\.)?inwise\.com\/track\//i, 'Inwise'],
    [/^(?:[^/]+\.)?viplus\.com\/track\//i, 'VIPlus'],
    [/^(?:[^/]+\.)?rs6\.net\/tn\.jsp/i, 'Constant Contact'],
    [/^(?:[^/]+\.)?cmail\d+\.com\/t\/|^(?:[^/]+\.)?createsend\d*\.com\/t\//i, 'Campaign Monitor'],
    [/^(?:[^/]+\.)?mjt\.lu\/lnk\//i, 'Mailjet'],
    [/^clicks\.aweber\.com\//i, 'AWeber'],
  ];

  // Parametres de suivi strictement non fonctionnels a retirer sans jamais re-encoder les autres octets de la query (factures signees!)
  const STRIP_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
    'mc_cid', 'mc_eid', 'fbclid', 'gclid', 'msclkid', 'yclid', '_hsenc', '_hsmi',
    'hsctatracking', 'mkt_tok', 'vero_id', 'oly_enc_id', 'oly_anon_id', 'rb_clickid',
    's_cid', 'trkemail'
  ]);

  // Parametres de redirection (uniquement apres validation d'un domaine de suivi reconnu — jamais 'q' seul sur un lien normal)
  const REDIRECT_PARAMS = ['url', 'u', 'redirect', 'redirect_url', 'target', 'dest', 'destination', 'link', 'goto', 'to', 'r'];

  // Retire uniquement les parametres STRIP_PARAMS en conservant les octets bruts intacts des autres parametres (ex: %20 reste %20).
  function cleanTrackingParams(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return rawUrl;
      const qIdx = rawUrl.indexOf('?');
      if (qIdx < 0) return rawUrl;
      const hIdx = rawUrl.indexOf('#', qIdx);
      const base = rawUrl.slice(0, qIdx);
      const query = hIdx >= 0 ? rawUrl.slice(qIdx + 1, hIdx) : rawUrl.slice(qIdx + 1);
      const hash = hIdx >= 0 ? rawUrl.slice(hIdx) : '';
      const parts = query.split('&');
      let changed = false;
      const kept = [];
      for (const part of parts) {
        if (!part) { kept.push(part); continue; }
        const eq = part.indexOf('=');
        const rawKey = eq >= 0 ? part.slice(0, eq) : part;
        let decKey = rawKey;
        try { decKey = decodeURIComponent(rawKey); } catch (e) {}
        if (STRIP_PARAMS.has(decKey.toLowerCase())) {
          changed = true;
        } else {
          kept.push(part);
        }
      }
      if (!changed) return rawUrl;
      return base + (kept.length ? '?' + kept.join('&') : '') + hash;
    } catch (e) {
      return rawUrl;
    }
  }

  function extractTargetUrl(href) {
    let parsed;
    try { parsed = new URL(href); } catch (e) { return ''; }
    const validateDest = (cand) => {
      try {
        const dest = new URL(cand);
        if ((dest.protocol !== 'http:' && dest.protocol !== 'https:') || dest.username || dest.password) return '';
        if (dest.hostname.toLowerCase() === parsed.hostname.toLowerCase()) return '';
        return cand;
      } catch (e) { return ''; }
    };
    // 1. Format Amazon SES : https://xxx.awstrack.me/L0/https:%2F%2Fexample.com%2Fpath/1/...
    const ses = parsed.pathname.match(/^\/L0\/(https?:%2F%2F[^/]+)/i);
    if (ses) {
      try {
        const dec = decodeURIComponent(ses[1]);
        const ok = validateDest(dec);
        if (ok) return ok;
      } catch (e) { /* ignore */ }
    }
    // 2. Parametres de requete (Mailtrack ?url=..., HubSpot, etc.)
    for (const p of REDIRECT_PARAMS) {
      const val = parsed.searchParams.get(p);
      if (!val) continue;
      let cand = val.trim();
      if (/^https?%3A%2F%2F/i.test(cand)) {
        try { cand = decodeURIComponent(cand); } catch (e) { /* ignore */ }
      }
      const ok = validateDest(cand);
      if (ok) return ok;
    }
    return '';
  }

  function matchTrackedLinkService(href) {
    let parsed;
    try { parsed = new URL(href); } catch (e) { return ''; }
    const hostPath = (parsed.hostname + parsed.pathname).toLowerCase();
    for (let i = 0; i < TRACKED_LINK_SERVICES.length; i++) {
      if (TRACKED_LINK_SERVICES[i][0].test(hostPath)) return TRACKED_LINK_SERVICES[i][1];
    }
    return '';
  }

  // Analyse un lien <a href="..."> (deballage multi-sauts jusqu'a 3 niveaux + conservation des octets de query).
  function inspectLink(href) {
    const raw = String(href || '').trim();
    if (!raw || !/^https?:\/\//i.test(raw)) {
      return { tracked: false, service: '', unwrap: false, cleanUrl: '', paramsStripped: false };
    }
    let cur = raw;
    let firstService = '';
    const seen = new Set([cur]);
    let unwrapped = false;
    for (let hop = 0; hop < 3; hop++) {
      const svc = matchTrackedLinkService(cur);
      if (!svc) break;
      if (!firstService) firstService = svc;
      const next = extractTargetUrl(cur);
      if (!next || seen.has(next)) {
        // Lien suivi opaque (ou 2e saut opaque) : ne pas promettre un deballage complet
        return { tracked: true, service: svc || firstService, unwrap: false, cleanUrl: '', paramsStripped: false };
      }
      seen.add(next);
      cur = next;
      unwrapped = true;
    }
    if (unwrapped) {
      return { tracked: true, service: firstService, unwrap: true, cleanUrl: cleanTrackingParams(cur), paramsStripped: true };
    }
    // Lien normal : retirer uniquement les parametres espions (utm_*, mc_eid, _hsenc, fbclid...) sans altérer les autres octets
    const cleaned = cleanTrackingParams(raw);
    if (cleaned !== raw) {
      return { tracked: true, service: '', unwrap: true, cleanUrl: cleaned, paramsStripped: true };
    }
    return { tracked: false, service: '', unwrap: false, cleanUrl: '', paramsStripped: false };
  }

  // Export des regles DNR statiques a generer dans rules_trackers.json (priority 3 : bat session allow priority 2).
  function buildDnrRules() {
    const rules = [];
    const seen = new Set();
    let id = 101;
    const add = (pat) => {
      const p = String(pat || '').trim();
      if (!p || seen.has(p.toLowerCase())) return;
      seen.add(p.toLowerCase());
      rules.push({
        id: id++,
        priority: 3,
        action: { type: 'block' },
        condition: {
          urlFilter: p,
          initiatorDomains: ['mail.google.com'],
          resourceTypes: ['image', 'other']
        }
      });
    };
    for (const [, list] of SERVICES) list.forEach(add);
    DNR_CNAME_PATHS.forEach(add);
    return rules;
  }

  const api = {
    SERVICES,
    CNAME_PATH_PATTERNS,
    DNR_CNAME_PATHS,
    originOfUrl,
    stripHash,
    isGmailProxy,
    isGmailSafeResource,
    hostOf,
    matchTrackerUrl,
    detectHiddenOrTiny,
    isSenderTrusted,
    classifyImage,
    extractBgUrls,
    cleanTrackingParams,
    inspectLink,
    buildDnrRules,
  };

  if (typeof globalThis !== 'undefined') globalThis.VmShield = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
