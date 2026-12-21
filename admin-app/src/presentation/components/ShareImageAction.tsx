// "Compartilhar imagem": draws the territory picture (map, outline, block
// numbers, who holds it and since when) and opens the system share sheet, so
// the admin can send it on WhatsApp right after designating. Offered only for
// an individual designation in force; the callers decide that.
import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { TerritoryImageSharer } from '../../data/territory-image-sharer';
import type { Territory } from '../../domain/models';
import { territoryImagePlan } from '../../domain/territoryImage';
import { colors, spacing } from '../theme';
import { Button, type ButtonVariant } from './Button';

export const SHARE_IMAGE_ERROR_MESSAGE =
  'Não foi possível gerar a imagem. Verifique a conexão com a internet e tente de novo. A designação não foi afetada.';

export interface ShareImageActionProps {
  /** Must carry `boundary` and `blocks` (the detail or the with-blocks listing). */
  readonly territory: Territory;
  readonly leaderName: string;
  readonly startedAt: Date;
  readonly sharer: TerritoryImageSharer;
  readonly variant?: ButtonVariant;
}

export function ShareImageAction({
  territory,
  leaderName,
  startedAt,
  sharer,
  variant = 'secondary',
}: ShareImageActionProps): React.JSX.Element {
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const inFlight = useRef(false);

  async function share(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsBusy(true);
    setHasFailed(false);
    try {
      // An empty outline cannot be framed: refuse it like any other failure.
      if (territory.boundary.length === 0) throw new Error('Territory without boundary.');
      const plan = territoryImagePlan({
        territoryName: territory.name,
        boundary: territory.boundary,
        blocks: territory.blocks,
        leaderName,
        startedAt,
      });
      await sharer.share(plan);
    } catch {
      setHasFailed(true);
    } finally {
      inFlight.current = false;
      setIsBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Button
        label="Compartilhar imagem"
        busyLabel="Gerando imagem…"
        busy={isBusy}
        variant={variant}
        onPress={share}
        testID="share-territory-image"
      />
      {hasFailed && (
        <Text accessible accessibilityRole="alert" style={styles.error}>
          {SHARE_IMAGE_ERROR_MESSAGE}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  error: {
    color: colors.dangerText,
    fontSize: 14,
  },
});
