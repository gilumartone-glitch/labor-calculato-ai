# Department consultation

- Department read-only views use ReadOnlyBoundary with explicit navigation/export exemptions and guarded state writers (including autosave/close flush); disabling the entire fieldset is forbidden because it blocks consultation.
- ReadOnlyBoundary is an interaction safeguard, not server authorization; keep existing database permissions unchanged and protect mutation callbacks separately from selection state.