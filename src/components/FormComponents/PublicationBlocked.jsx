import React from "react";
import { I18n } from "../I18n";
import { organizationLabel } from "../../utils/organizationUtils";

/** What a reviewer reads when a record's organizations stop its publication. */
const BLOCKING_REASONS = {
  merged: ({ name, mergedInto }, language) => {
    const target = organizationLabel(mergedInto, language);
    return {
      en: `"${name}" was merged into "${target}". In the record, click Switch on this contact.`,
      fr: `« ${name} » a été fusionnée avec « ${target} ». Dans l'enregistrement, cliquez sur Changer pour ce contact.`,
    };
  },
  unapproved: ({ name }) => ({
    en: `"${name}" is in the CIOOS list but not approved yet. Approve it under Organizations.`,
    fr: `« ${name} » est dans la liste du SIOOC mais pas encore approuvée. Approuvez-la sous Organisations.`,
  }),
  requested: ({ name }) => ({
    en: `"${name}" is a pending request. Decide it under Organizations, "Requested in the form".`,
    fr: `« ${name} » est une demande en attente. Traitez-la sous Organisations, « Demandées dans le formulaire ».`,
  }),
  unlinked: ({ name }) => ({
    en: `"${name}" was typed by hand. In the record, pick it from the CIOOS list or request it.`,
    fr: `« ${name} » a été saisie à la main. Dans l'enregistrement, choisissez-la dans la liste du SIOOC ou demandez-la.`,
  }),
  unknown: ({ name }) => ({
    en: `"${name}" is no longer in the CIOOS list. In the record, pick another organization.`,
    fr: `« ${name} » n'est plus dans la liste du SIOOC. Dans l'enregistrement, choisissez une autre organisation.`,
  }),
};

export default function PublicationBlocked({ blocking, language }) {
  return (
    <>
      <I18n
        en="Cannot publish yet. Fix these contacts' organizations first:"
        fr="Publication impossible pour l'instant. Corrigez d'abord l'organisation de ces contacts :"
      />
      <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
        {blocking.map((problem) => {
          const text = BLOCKING_REASONS[problem.reason](problem, language);
          return (
            <li key={problem.position}>
              <I18n
                en={`Contact ${problem.position + 1}: ${text.en}`}
                fr={`Contact ${problem.position + 1} : ${text.fr}`}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
