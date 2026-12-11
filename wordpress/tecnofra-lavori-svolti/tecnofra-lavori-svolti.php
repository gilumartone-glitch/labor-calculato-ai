<?php
/**
 * Plugin Name: Tecnofra – Galleria Lavori svolti
 * Description: Shortcode [tecnofra_lavori] con i lavori pubblicati da TecnofraLab (Marketing › Lavori svolti).
 * Version: 1.0.0
 * Author: Tecnofra
 */
if ( ! defined( 'ABSPATH' ) ) { exit; }

if ( ! function_exists( 'tecnofra_lavori_config' ) ) {
	function tecnofra_lavori_config() {
		return array(
			'url'       => 'https://oylveuwfvsijguwzlauw.supabase.co',
			// Chiave pubblica (ruolo anon): può leggere solo lavori_pubblici().
			'anon'      => 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im95bHZldXdmdnNpamd1d3psYXV3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg1OTU4NjMsImV4cCI6MjA5NDE3MTg2M30.lSrUmQLS1ilqPKwdUoCZwZslnai_Z8BIqODm02C92MI',
			'bucket'    => 'lavori-svolti',
			'contatti'  => home_url( '/contatti/' ),
			'script_id' => 28060,
		);
	}
}

if ( ! function_exists( 'tecnofra_lavori_dati' ) ) {
	function tecnofra_lavori_dati() {
		$cache = get_transient( 'tecnofra_lavori_v1' );
		if ( is_array( $cache ) ) {
			return $cache;
		}
		$c   = tecnofra_lavori_config();
		$res = wp_remote_post(
			$c['url'] . '/rest/v1/rpc/lavori_pubblici',
			array(
				'timeout' => 8,
				'headers' => array(
					'apikey'        => $c['anon'],
					'Authorization' => 'Bearer ' . $c['anon'],
					'Content-Type'  => 'application/json',
				),
				'body'    => '{}',
			)
		);
		if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			set_transient( 'tecnofra_lavori_v1', array(), MINUTE_IN_SECONDS );
			return array();
		}
		$dati = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $dati ) ) {
			$dati = array();
		}
		set_transient( 'tecnofra_lavori_v1', $dati, 10 * MINUTE_IN_SECONDS );
		return $dati;
	}
}

if ( ! function_exists( 'tecnofra_lavori_shortcode' ) ) {
	function tecnofra_lavori_shortcode( $atts = array() ) {
		$atts = shortcode_atts( array( 'anteprima' => '', 'img' => '' ), $atts, 'tecnofra_lavori' );
		$c    = tecnofra_lavori_config();
		$dati = tecnofra_lavori_dati();
		$conf = array(
			'rpc'      => $c['url'] . '/rest/v1/rpc/lavori_pubblici',
			'anon'     => $c['anon'],
			'img'      => $c['url'] . '/functions/v1/lavori-foto?p=',
			'contatti' => $c['contatti'],
		);
		// Anteprima di impaginazione con dati di prova (JSON in base64): solo per chi modifica le pagine.
		if ( $atts['anteprima'] && current_user_can( 'edit_pages' ) ) {
			$prova = json_decode( base64_decode( $atts['anteprima'] ), true );
			if ( is_array( $prova ) ) {
				$dati        = $prova;
				$conf['rpc'] = '';
				if ( $atts['img'] ) {
					$conf['img'] = esc_url_raw( $atts['img'] );
				}
			}
		}
		$elenco = '';
		foreach ( $dati as $l ) {
			$elenco .= '<li><strong>' . esc_html( $l['spettacolo'] ) . '</strong>'
				. ( ! empty( $l['lavorazioni'] ) ? ' — ' . esc_html( $l['lavorazioni'] ) : '' ) . '</li>';
		}
		$html  = '<div class="tfl" id="tfl" data-conf="' . esc_attr( wp_json_encode( $conf, JSON_UNESCAPED_SLASHES ) ) . '"'
			. ' data-lavori="' . esc_attr( wp_json_encode( $dati, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ) . '">'
			. '<noscript><ul class="tfl-noscript">' . $elenco . '</ul></noscript></div>';
		$html .= do_shortcode( '[wpcode id="' . (int) $c['script_id'] . '"]' );
		return $html;
	}
	add_shortcode( 'tecnofra_lavori', 'tecnofra_lavori_shortcode' );
}
